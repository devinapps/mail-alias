import 'reflect-metadata';
import { Inject, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Writable } from 'node:stream';
import { Client, Pool, type PoolClient } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { DbModule, PG_POOL } from '../../src/db/db.module';
import { createPool, createPoolFromEnv, POOL_DEFAULTS } from '../../src/db/pool';
import {
  advisoryXactLock,
  LockBusyError,
  selectForUpdate,
  type Tx,
  withSessionAdvisoryLock,
  withTransaction,
} from '../../src/db/transaction';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// Chặn câu lệnh của mọi kết nối pool cho mượn: hook trả Promise thì dùng nó thay cho câu lệnh thật (ví dụ reject để giả
// lỗi), trả undefined thì câu lệnh chạy thật. Chỉ dùng cho pool riêng của test và đừng gọi pool.query trên pool đó.
interface QueryInterceptor {
  hook?: (text: string) => Promise<unknown> | undefined;
}
function interceptQueries(target: Pool): QueryInterceptor {
  const interceptor: QueryInterceptor = {};
  const connect = target.connect.bind(target) as () => Promise<PoolClient>;
  (target as unknown as { connect: () => Promise<PoolClient> }).connect = async () => {
    const client = await connect();
    const query = client.query.bind(client) as (...args: unknown[]) => unknown;
    (client as unknown as { query: (...args: unknown[]) => unknown }).query = (text: unknown, ...rest: unknown[]) =>
      interceptor.hook?.(String(text)) ?? query(text, ...rest);
    return client;
  };
  return interceptor;
}

const injected = (what: string): Promise<never> => Promise.reject(new Error(`lỗi giả lập: ${what}`));

class MemoryStream extends Writable {
  text = '';
  override _write(chunk: Buffer, _encoding: string, callback: () => void): void {
    this.text += chunk.toString('utf8');
    callback();
  }
}

describe('pool, giao dịch và khóa (DSN-1/CMP-15)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let admin: Client;

  const advisoryLockCount = async (): Promise<number> =>
    Number(
      (await admin.query<{ n: string }>("SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())")).rows[0]?.n,
    );

  // Chờ cho tới khi có đúng `count` kết nối đang chờ một khóa.
  async function waitForBlocked(count: number): Promise<void> {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const result = await admin.query<{ n: string }>(
        "SELECT count(*) AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()",
      );
      if (Number(result.rows[0]?.n) === count) return;
      await sleep(25);
    }
    throw new Error('không thấy kết nối nào đang chờ khóa');
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = createPool(database.connectionUri);
    admin = new Client({ connectionString: database.connectionUri });
    await admin.connect();
    await admin.query('CREATE TABLE item (id integer PRIMARY KEY, label text NOT NULL)');
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await admin.end();
    await pool.end();
    await database.drop();
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await admin.query('TRUNCATE item');
  });

  describe('withTransaction', () => {
    it('chạy fn trong một giao dịch, COMMIT khi fn xong và trả giá trị của fn', async () => {
      const value = await withTransaction(pool, async (tx) => {
        await tx.query("INSERT INTO item VALUES (1, 'a')");
        const inside = await tx.query('SELECT count(*)::int AS n FROM item');
        const outside = await admin.query('SELECT count(*)::int AS n FROM item');
        expect([inside.rows[0], outside.rows[0]]).toEqual([{ n: 1 }, { n: 0 }]);
        return 'xong';
      });

      expect(value).toBe('xong');
      expect((await admin.query('SELECT id, label FROM item')).rows).toEqual([{ id: 1, label: 'a' }]);
    });

    it('fn ném lỗi thì ROLLBACK và ném lại đúng lỗi đó', async () => {
      const boom = new Error('boom');

      await expect(
        withTransaction(pool, async (tx) => {
          await tx.query("INSERT INTO item VALUES (1, 'a')");
          throw boom;
        }),
      ).rejects.toBe(boom);

      expect((await admin.query('SELECT count(*)::int AS n FROM item')).rows).toEqual([{ n: 0 }]);
    });

    it('lỗi SQL giữa chừng cũng ROLLBACK cả giao dịch', async () => {
      await expect(
        withTransaction(pool, async (tx) => {
          await tx.query("INSERT INTO item VALUES (1, 'a')");
          await tx.query("INSERT INTO item VALUES (1, 'trùng khóa')");
        }),
      ).rejects.toThrow(/duplicate key/);

      expect((await admin.query('SELECT count(*)::int AS n FROM item')).rows).toEqual([{ n: 0 }]);
    });

    it('trả kết nối về pool sau commit và sau rollback', async () => {
      const small = createPool(database.connectionUri, { max: 1 });
      try {
        await withTransaction(small, (tx) => tx.query('SELECT 1'));
        await expect(
          withTransaction(small, () => {
            throw new Error('x');
          }),
        ).rejects.toThrow('x');

        expect(small.totalCount).toBe(1);
        expect(small.idleCount).toBe(1);
        expect((await small.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);
      } finally {
        await small.end();
      }
    });
  });

  describe('hủy kết nối khi không chắc trạng thái (release(true))', () => {
    let single: Pool;
    let intercept: QueryInterceptor;

    const backendPid = async (): Promise<number> =>
      (await withTransaction(single, (tx) => tx.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))).rows[0]!.pid;

    beforeEach(() => {
      single = createPool(database.connectionUri, { max: 1 });
      intercept = interceptQueries(single);
    });
    afterEach(async () => {
      intercept.hook = undefined;
      await single.end();
    });

    // Kết nối bị hủy: pool không còn giữ nó và câu lệnh kế tiếp chạy trên kết nối MỚI (pid khác).
    async function expectDiscardedThenFresh(pidBefore: number): Promise<void> {
      intercept.hook = undefined;
      expect(single.totalCount).toBe(0);
      expect(await backendPid()).not.toBe(pidBefore);
      expect(single.totalCount).toBe(1);
    }

    it('ROLLBACK lỗi: ném lại lỗi của fn và hủy kết nối', async () => {
      const pidBefore = await backendPid();
      const boom = new Error('boom');
      intercept.hook = (text) => (text === 'ROLLBACK' ? injected('ROLLBACK') : undefined);

      await expect(
        withTransaction(single, async () => {
          throw boom;
        }),
      ).rejects.toBe(boom);

      await expectDiscardedThenFresh(pidBefore);
    });

    it('BEGIN lỗi: ném lỗi đó và hủy kết nối', async () => {
      const pidBefore = await backendPid();
      let ran = false;
      intercept.hook = (text) => (text === 'BEGIN' ? injected('BEGIN') : undefined);

      await expect(
        withTransaction(single, async () => {
          ran = true;
        }),
      ).rejects.toThrow('lỗi giả lập: BEGIN');

      expect(ran).toBe(false);
      await expectDiscardedThenFresh(pidBefore);
    });

    it('COMMIT lỗi: ném lỗi đó và hủy kết nối (kết quả COMMIT không chắc)', async () => {
      const pidBefore = await backendPid();
      intercept.hook = (text) => (text === 'COMMIT' ? injected('COMMIT') : undefined);

      await expect(withTransaction(single, (tx) => tx.query('SELECT 1'))).rejects.toThrow('lỗi giả lập: COMMIT');

      await expectDiscardedThenFresh(pidBefore);
    });

    it('khóa phiên: câu lệnh lấy khóa lỗi thì hủy kết nối, không chạy fn', async () => {
      const pidBefore = await backendPid();
      let ran = false;
      intercept.hook = (text) => (text.includes('pg_try_advisory_lock') ? injected('lock') : undefined);

      await expect(
        withSessionAdvisoryLock(single, 'addr:a@example.test', async () => {
          ran = true;
        }),
      ).rejects.toThrow('lỗi giả lập: lock');

      expect(ran).toBe(false);
      await expectDiscardedThenFresh(pidBefore);
    });

    it('khóa phiên: pg_advisory_unlock không trả true thì hủy kết nối và PostgreSQL nhả khóa khi kết nối đóng', async () => {
      const pidBefore = await backendPid();
      intercept.hook = (text) =>
        text.includes('pg_advisory_unlock') ? Promise.resolve({ rows: [{ ok: false }] }) : undefined;

      const result = await withSessionAdvisoryLock(single, 'addr:a@example.test', async () => 'xong');

      expect(result).toEqual({ acquired: true, value: 'xong' });
      for (let attempt = 0; attempt < 200 && (await advisoryLockCount()) !== 0; attempt += 1) await sleep(25);
      expect(await advisoryLockCount()).toBe(0);
      await expectDiscardedThenFresh(pidBefore);
    });
  });

  describe('Tx sau khi withTransaction kết thúc', () => {
    it('dùng tx đã lưu sau khi hàm trả về thì ném lỗi rõ ràng và không chạm kết nối', async () => {
      let stored!: Tx;
      await withTransaction(pool, async (tx) => {
        stored = tx;
      });

      await expect(stored.query("INSERT INTO item VALUES (1, 'muộn')")).rejects.toThrow(
        'Giao dịch đã kết thúc: không được dùng tx ngoài hàm của withTransaction',
      );
      expect((await admin.query('SELECT count(*)::int AS n FROM item')).rows).toEqual([{ n: 0 }]);
    });

    it('tx cũng đã đóng sau khi fn ném lỗi', async () => {
      let stored!: Tx;
      await expect(
        withTransaction(pool, async (tx) => {
          stored = tx;
          throw new Error('x');
        }),
      ).rejects.toThrow('x');

      await expect(stored.query('SELECT 1')).rejects.toThrow('Giao dịch đã kết thúc');
    });

    it('truy vấn bắn rồi quên chạy sau khi fn trả về bị từ chối, không lọt vào kết nối của người dùng kế tiếp', async () => {
      const single = createPool(database.connectionUri, { max: 1 });
      try {
        let late!: Promise<unknown>;
        await withTransaction(single, async (tx) => {
          late = sleep(20).then(() => tx.query("INSERT INTO item VALUES (2, 'bắn rồi quên')"));
          late.catch(() => undefined);
        });

        await expect(late).rejects.toThrow('Giao dịch đã kết thúc');
        await single.query('SELECT 1');
        expect((await admin.query('SELECT count(*)::int AS n FROM item')).rows).toEqual([{ n: 0 }]);
      } finally {
        await single.end();
      }
    });
  });

  describe('advisoryXactLock (pg_advisory_xact_lock)', () => {
    it('giữ khóa tới hết giao dịch: giao dịch khác cùng khóa phải chờ, khác khóa thì không', async () => {
      const events: string[] = [];
      let release!: () => void;
      const holding = new Promise<void>((resolve) => (release = resolve));
      let held!: () => void;
      const heldSignal = new Promise<void>((resolve) => (held = resolve));

      const first = withTransaction(pool, async (tx) => {
        await advisoryXactLock(tx, 'login:account:k1');
        events.push('first có khóa');
        held();
        await holding;
        events.push('first xong');
      });
      await heldSignal;

      const second = withTransaction(pool, async (tx) => {
        await advisoryXactLock(tx, 'login:account:k1');
        events.push('second có khóa');
      });
      const other = withTransaction(pool, async (tx) => {
        await advisoryXactLock(tx, 'login:account:k2');
        events.push('khóa khác');
      });
      await other;
      await waitForBlocked(1);
      expect(events).toEqual(['first có khóa', 'khóa khác']);

      release();
      await Promise.all([first, second]);
      expect(events).toEqual(['first có khóa', 'khóa khác', 'first xong', 'second có khóa']);
    });

    it('khóa dùng hashtext(key) của PostgreSQL và nhả ngay khi COMMIT hay ROLLBACK', async () => {
      await withTransaction(pool, async (tx) => {
        await advisoryXactLock(tx, 'login:source:s1');
        const other = new Client({ connectionString: database.connectionUri });
        await other.connect();
        try {
          const probe = await other.query<{ got: boolean }>(
            "SELECT pg_try_advisory_xact_lock(hashtext('login:source:s1')) AS got",
          );
          expect(probe.rows).toEqual([{ got: false }]);
        } finally {
          await other.end();
        }
      });
      expect(await advisoryLockCount()).toBe(0);

      await expect(
        withTransaction(pool, async (tx) => {
          await advisoryXactLock(tx, 'login:source:s2');
          throw new Error('x');
        }),
      ).rejects.toThrow('x');
      expect(await advisoryLockCount()).toBe(0);
    });
  });

  describe('selectForUpdate', () => {
    beforeEach(async () => {
      await admin.query("INSERT INTO item VALUES (1, 'a')");
    });

    it('khóa dòng và trả các dòng đọc được', async () => {
      const rows = await withTransaction(pool, async (tx) => {
        const result = await selectForUpdate<{ id: number; label: string }>(
          tx,
          'SELECT id, label FROM item WHERE id = $1',
          [1],
        );
        const locks = await admin.query<{ n: string }>("SELECT count(*) AS n FROM pg_locks WHERE locktype = 'transactionid' AND granted");
        expect(Number(locks.rows[0]?.n)).toBeGreaterThanOrEqual(1);
        return result.rows;
      });

      expect(rows).toEqual([{ id: 1, label: 'a' }]);
    });

    it('mặc định chờ: giao dịch thứ hai đợi tới khi giao dịch đầu COMMIT', async () => {
      const events: string[] = [];
      let release!: () => void;
      const holding = new Promise<void>((resolve) => (release = resolve));
      let held!: () => void;
      const heldSignal = new Promise<void>((resolve) => (held = resolve));

      const first = withTransaction(pool, async (tx) => {
        await selectForUpdate(tx, 'SELECT id FROM item WHERE id = 1');
        held();
        await holding;
        events.push('first commit');
      });
      await heldSignal;
      const second = withTransaction(pool, async (tx) => {
        await selectForUpdate(tx, 'SELECT id FROM item WHERE id = 1');
        events.push('second có khóa');
      });
      await waitForBlocked(1);
      expect(events).toEqual([]);

      release();
      await Promise.all([first, second]);
      expect(events).toEqual(['first commit', 'second có khóa']);
    });

    it('nowait: khóa đang bận thì ném LockBusyError ngay, không chờ', async () => {
      let release!: () => void;
      const holding = new Promise<void>((resolve) => (release = resolve));
      let held!: () => void;
      const heldSignal = new Promise<void>((resolve) => (held = resolve));
      const first = withTransaction(pool, async (tx) => {
        await selectForUpdate(tx, 'SELECT id FROM item WHERE id = 1');
        held();
        await holding;
      });
      await heldSignal;

      const attempt = withTransaction(pool, (tx) =>
        selectForUpdate(tx, 'SELECT id FROM item WHERE id = 1', [], { nowait: true }),
      );
      await expect(attempt).rejects.toBeInstanceOf(LockBusyError);
      await expect(attempt).rejects.toThrow('Khóa dòng đang bận');

      release();
      await first;
      const free = await withTransaction(pool, (tx) =>
        selectForUpdate<{ id: number }>(tx, 'SELECT id FROM item WHERE id = 1', [], { nowait: true }),
      );
      expect(free.rows).toEqual([{ id: 1 }]);
    });

    it('lỗi khác 55P03 không bị đổi thành LockBusyError', async () => {
      await expect(
        withTransaction(pool, (tx) => selectForUpdate(tx, 'SELECT nope FROM item', [], { nowait: true })),
      ).rejects.toThrow(/column "nope" does not exist/);
    });

    const GUARD_MESSAGE =
      'selectForUpdate tự thêm FOR UPDATE, câu truy vấn không được có sẵn FOR UPDATE, FOR NO KEY UPDATE, FOR SHARE hay FOR KEY SHARE';

    it.each([
      ['SELECT id FROM item FOR UPDATE'],
      ['SELECT id FROM item FOR SHARE'],
      ['SELECT id FROM item FOR NO KEY UPDATE'],
      ['SELECT id FROM item FOR KEY SHARE'],
      ['SELECT id FROM item for\n  update'],
      ['SELECT id FROM item FOR /* x */ KEY\tSHARE'],
    ])('từ chối câu SELECT đã có khóa dòng: %j', async (sql) => {
      await expect(withTransaction(pool, (tx) => selectForUpdate(tx, sql))).rejects.toThrow(GUARD_MESSAGE);
    });

    it.each([
      ["SELECT id FROM item WHERE label <> 'FOR UPDATE'"],
      ['SELECT id FROM item /* FOR UPDATE */'],
      ['SELECT id FROM item -- FOR SHARE'],
      ['SELECT id FROM item WHERE label <> $$FOR NO KEY UPDATE$$'],
      ['SELECT id AS "for update" FROM item'],
    ])('chấp nhận FOR UPDATE nằm trong chú thích, chuỗi hay tên: %j', async (sql) => {
      const result = await withTransaction(pool, (tx) => selectForUpdate<{ id?: number }>(tx, sql));
      expect(result.rowCount).toBe(1);
    });

    it('chú thích -- ở cuối câu không nuốt FOR UPDATE: dòng thật sự bị khóa', async () => {
      await withTransaction(pool, async (tx) => {
        await selectForUpdate(tx, 'SELECT id FROM item WHERE id = 1 -- khóa dòng này');
        await expect(admin.query('SELECT id FROM item WHERE id = 1 FOR UPDATE NOWAIT')).rejects.toMatchObject({
          code: '55P03',
        });
      });
    });

    it('dấu ; ở cuối câu được bỏ, nowait vẫn hoạt động', async () => {
      const result = await withTransaction(pool, (tx) =>
        selectForUpdate<{ id: number }>(tx, 'SELECT id FROM item WHERE id = 1;\n', [], { nowait: true }),
      );
      expect(result.rows).toEqual([{ id: 1 }]);
    });
  });

  describe('withSessionAdvisoryLock (pg_try_advisory_lock, khóa phiên)', () => {
    it('lấy được khóa thì chạy fn, trả { acquired: true, value } và nhả khóa sau đó', async () => {
      const result = await withSessionAdvisoryLock(pool, 'addr:a@example.test', async () => {
        expect(await advisoryLockCount()).toBe(1);
        return 42;
      });

      expect(result).toEqual({ acquired: true, value: 42 });
      expect(await advisoryLockCount()).toBe(0);
    });

    it('khóa đang bị giữ thì trả { acquired: false } và không chạy fn; khác khóa thì chạy', async () => {
      let ran = false;
      const outer = await withSessionAdvisoryLock(pool, 'addr:a@example.test', async () => {
        const same = await withSessionAdvisoryLock(pool, 'addr:a@example.test', async () => {
          ran = true;
        });
        const different = await withSessionAdvisoryLock(pool, 'addr:b@example.test', async () => 'b');
        return { same, different };
      });

      expect(ran).toBe(false);
      expect(outer).toEqual({
        acquired: true,
        value: { same: { acquired: false }, different: { acquired: true, value: 'b' } },
      });
    });

    it('fn ném lỗi thì khóa vẫn được nhả và lỗi được ném lại', async () => {
      const boom = new Error('boom');

      await expect(
        withSessionAdvisoryLock(pool, 'addr:a@example.test', async () => {
          throw boom;
        }),
      ).rejects.toBe(boom);

      expect(await advisoryLockCount()).toBe(0);
      const again = await withSessionAdvisoryLock(pool, 'addr:a@example.test', async () => 'ok');
      expect(again).toEqual({ acquired: true, value: 'ok' });
    });

    it('không rò khóa sang kết nối khác trong pool: pool chỉ có một kết nối vẫn không còn khóa sau khi dùng', async () => {
      const single = createPool(database.connectionUri, { max: 1 });
      try {
        await withSessionAdvisoryLock(single, 'addr:a@example.test', async () => undefined);
        await expect(
          withSessionAdvisoryLock(single, 'addr:b@example.test', async () => {
            throw new Error('x');
          }),
        ).rejects.toThrow('x');

        expect(await advisoryLockCount()).toBe(0);
        expect(single.totalCount).toBe(1);
        const probe = await single.query<{ got: boolean }>("SELECT pg_try_advisory_lock(hashtext('addr:a@example.test')) AS got");
        expect(probe.rows).toEqual([{ got: true }]);
        await single.query("SELECT pg_advisory_unlock(hashtext('addr:a@example.test'))");
      } finally {
        await single.end();
      }
    });

    it('kết nối giữ khóa bị đóng giữa chừng thì PostgreSQL nhả khóa (tiến trình chết không kẹt khóa)', async () => {
      const sacrificial = createPool(database.connectionUri, {
        max: 1,
        logger: createLogger({ stream: new MemoryStream() }),
      });
      let finish!: () => void;
      const hold = new Promise<void>((resolve) => (finish = resolve));
      const running = withSessionAdvisoryLock(sacrificial, 'addr:dead@example.test', () => hold);
      for (let attempt = 0; attempt < 200 && (await advisoryLockCount()) === 0; attempt += 1) await sleep(25);
      expect(await advisoryLockCount()).toBe(1);

      await admin.query(
        "SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())",
      );
      for (let attempt = 0; attempt < 200 && (await advisoryLockCount()) !== 0; attempt += 1) await sleep(25);
      expect(await advisoryLockCount()).toBe(0);

      finish();
      // Kết nối đã chết nên bước nhả khóa lỗi; withSessionAdvisoryLock vẫn phải kết thúc, không treo.
      await running.catch(() => undefined);
      await sacrificial.end();
    });
  });

  describe('createPool: giới hạn tường minh', () => {
    // pg_settings.setting của hai tham số này tính bằng mili giây.
    const setting = async (target: Pool, name: string): Promise<number> =>
      Number(
        (
          await withTransaction(target, (tx) =>
            tx.query<{ setting: string }>('SELECT setting FROM pg_settings WHERE name = $1', [name]),
          )
        ).rows[0]?.setting,
      );

    it('mặc định đặt max, connectionTimeoutMillis, idleTimeoutMillis, statement_timeout, idle_in_transaction_session_timeout', async () => {
      const defaults = createPool(database.connectionUri);
      try {
        expect(POOL_DEFAULTS.max).toBeGreaterThanOrEqual(2);
        expect(POOL_DEFAULTS.connectionTimeoutMillis).toBeGreaterThan(0);
        expect(POOL_DEFAULTS.idleTimeoutMillis).toBeGreaterThan(0);
        expect(POOL_DEFAULTS.statement_timeout).toBeGreaterThan(0);
        expect(POOL_DEFAULTS.idle_in_transaction_session_timeout).toBeGreaterThan(0);
        expect(defaults.options).toMatchObject({
          max: POOL_DEFAULTS.max,
          connectionTimeoutMillis: POOL_DEFAULTS.connectionTimeoutMillis,
          idleTimeoutMillis: POOL_DEFAULTS.idleTimeoutMillis,
        });
        expect(await setting(defaults, 'statement_timeout')).toBe(POOL_DEFAULTS.statement_timeout);
        expect(await setting(defaults, 'idle_in_transaction_session_timeout')).toBe(
          POOL_DEFAULTS.idle_in_transaction_session_timeout,
        );
      } finally {
        await defaults.end();
      }
    });

    it('tùy chọn của người gọi thắng mặc định', async () => {
      const custom = createPool(database.connectionUri, {
        max: 3,
        connectionTimeoutMillis: 1234,
        idleTimeoutMillis: 5678,
        statement_timeout: 4321,
        idle_in_transaction_session_timeout: 8765,
      });
      try {
        expect(custom.options).toMatchObject({ max: 3, connectionTimeoutMillis: 1234, idleTimeoutMillis: 5678 });
        expect(await setting(custom, 'statement_timeout')).toBe(4321);
        expect(await setting(custom, 'idle_in_transaction_session_timeout')).toBe(8765);
      } finally {
        await custom.end();
      }
    });

    it('statement_timeout hủy câu lệnh chạy quá lâu', async () => {
      const short = createPool(database.connectionUri, { statement_timeout: 150 });
      try {
        await expect(withTransaction(short, (tx) => tx.query('SELECT pg_sleep(2)'))).rejects.toMatchObject({
          code: '57014',
        });
      } finally {
        await short.end();
      }
    });

    it('max bằng số người giữ khóa phiên: mỗi người cần thêm kết nối cho giao dịch nên pool.connect() hết hạn thay vì treo mãi', async () => {
      const tight = createPool(database.connectionUri, { max: 2, connectionTimeoutMillis: 300 });
      try {
        let bothHold!: () => void;
        const ready = new Promise<void>((resolve) => (bothHold = resolve));
        let holding = 0;
        const holder = (key: string): Promise<unknown> =>
          withSessionAdvisoryLock(tight, key, async () => {
            holding += 1;
            if (holding === 2) bothHold();
            await ready;
            // Cả hai đang giữ một kết nối, pool hết chỗ: kết nối thứ ba không bao giờ có.
            return withTransaction(tight, (tx) => tx.query('SELECT 1'));
          });

        const results = await Promise.allSettled([holder('addr:a@example.test'), holder('addr:b@example.test')]);

        expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
        for (const result of results) {
          expect(String((result as PromiseRejectedResult).reason)).toMatch(/timeout exceeded when trying to connect/);
        }
        expect(await advisoryLockCount()).toBe(0);
      } finally {
        await tight.end();
      }
    }, 15_000);

    it('giao dịch treo bị PostgreSQL kết thúc bởi idle_in_transaction_session_timeout, không giữ khóa mãi', async () => {
      const output = new MemoryStream();
      const impatient = createPool(database.connectionUri, {
        idle_in_transaction_session_timeout: 200,
        logger: createLogger({ stream: output }),
      });
      try {
        await expect(
          withTransaction(impatient, async (tx) => {
            await tx.query("INSERT INTO item VALUES (7, 'treo')");
            await sleep(900);
            await tx.query('SELECT 1');
          }),
        ).rejects.toThrow();

        const sessions = await admin.query<{ n: string }>(
          "SELECT count(*) AS n FROM pg_stat_activity WHERE state = 'idle in transaction' AND datname = current_database()",
        );
        expect(Number(sessions.rows[0]?.n)).toBe(0);
        expect((await admin.query('SELECT count(*)::int AS n FROM item')).rows).toEqual([{ n: 0 }]);
        expect(impatient.totalCount).toBe(0);
        expect(output.text).toContain('terminating connection due to idle-in-transaction timeout');
      } finally {
        await impatient.end();
      }
    });
  });

  describe('lỗi kết nối được ghi log (chỉ tên và thông điệp)', () => {
    const SECRET = 's3cr3t-pw-xyz';

    async function waitForOutput(output: MemoryStream, text: string): Promise<void> {
      for (let attempt = 0; attempt < 200 && !output.text.includes(text); attempt += 1) await sleep(25);
    }

    it('kết nối rảnh bị cắt: pool ghi log tên và thông điệp lỗi, không có chuỗi kết nối', async () => {
      const output = new MemoryStream();
      const logged = createPool(database.connectionUri, { max: 1, logger: createLogger({ stream: output }) });
      try {
        const pid = (await withTransaction(logged, (tx) => tx.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')))
          .rows[0]!.pid;
        await admin.query('SELECT pg_terminate_backend($1)', [pid]);
        await waitForOutput(output, 'terminating connection');

        expect(output.text).toContain('terminating connection due to administrator command');
        expect(output.text).toMatch(/"errName":"[^"]+"/);
        expect(output.text).not.toContain(database.connectionUri);
      } finally {
        await logged.end();
      }
    });

    it('kết nối đang cho mượn bị cắt khi fn làm việc khác: withTransaction ghi log thay vì nuốt im lặng', async () => {
      const output = new MemoryStream();
      const logged = createPool(database.connectionUri, { max: 1, logger: createLogger({ stream: output }) });
      try {
        await expect(
          withTransaction(logged, async (tx) => {
            const pid = (await tx.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
            await admin.query('SELECT pg_terminate_backend($1)', [pid]);
            await sleep(300);
            await tx.query('SELECT 1');
          }),
        ).rejects.toThrow();

        expect(output.text).toContain('terminating connection due to administrator command');
        expect(output.text).not.toContain(database.connectionUri);
      } finally {
        await logged.end();
      }
    });

    it('khóa phiên: kết nối bị cắt khi đang giữ khóa cũng được ghi log', async () => {
      const output = new MemoryStream();
      const logged = createPool(database.connectionUri, { max: 1, logger: createLogger({ stream: output }) });
      try {
        await withSessionAdvisoryLock(logged, 'addr:log@example.test', async () => {
          await admin.query(
            "SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())",
          );
          await sleep(300);
        }).catch(() => undefined);

        expect(output.text).toContain('terminating connection due to administrator command');
      } finally {
        await logged.end();
      }
    });

    it('lỗi chứa chuỗi kết nối trong thông điệp hay thuộc tính: log không có chuỗi kết nối, mật khẩu, và không in cả đối tượng lỗi', async () => {
      const output = new MemoryStream();
      const url = new URL(database.connectionUri);
      url.password = SECRET;
      const logged = createPool(url.toString(), { logger: createLogger({ stream: output }) });
      try {
        const leaky = Object.assign(new Error(`boom ${url.toString()} và ${SECRET}`), {
          connectionString: url.toString(),
          config: { password: SECRET },
          detail: `tail ${SECRET}`,
        });
        logged.emit('error', leaky);

        expect(output.text).toContain('boom');
        expect(output.text).toContain('"errName":"Error"');
        expect(output.text).not.toContain(url.toString());
        expect(output.text).not.toContain(SECRET);
        expect(output.text).not.toContain('tail');
        expect(output.text).not.toContain('"stack"');
      } finally {
        await logged.end();
      }
    });

    it('pool tạo bằng createPoolFromEnv không đòi logger: lỗi vẫn không làm sập tiến trình', async () => {
      const output = new MemoryStream();
      const fromEnv = createPoolFromEnv(
        { DATABASE_URL: database.connectionUri },
        { logger: createLogger({ stream: output }) },
      );
      try {
        expect(() => fromEnv.emit('error', new Error('x'))).not.toThrow();
        expect(output.text).toContain('"errMessage":"x"');
      } finally {
        await fromEnv.end();
      }
    });
  });

  describe('createPoolFromEnv và DbModule', () => {
    it('thiếu DATABASE_URL thì ném lỗi nêu tên biến', () => {
      expect(() => createPoolFromEnv({})).toThrow('Thiếu biến môi trường DATABASE_URL (chuỗi kết nối PostgreSQL)');
    });

    it('createPoolFromEnv trả pool kết nối tới DATABASE_URL', async () => {
      const fromEnv = createPoolFromEnv({ DATABASE_URL: database.connectionUri });
      try {
        expect((await fromEnv.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);
      } finally {
        await fromEnv.end();
      }
    });

    describe('DbModule', () => {
      const saved = process.env.DATABASE_URL;
      beforeEach(() => {
        process.env.DATABASE_URL = database.connectionUri;
      });
      afterEach(() => {
        if (saved === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = saved;
      });

      it('cung cấp PG_POOL từ DATABASE_URL và đóng pool khi ứng dụng tắt', async () => {
        @Injectable()
        class Probe {
          constructor(@Inject(PG_POOL) readonly pool: Pool) {}
        }
        @Module({ imports: [DbModule], providers: [Probe] })
        class TestModule {}

        const app = await NestFactory.createApplicationContext(TestModule, { logger: false });
        const injected = app.get(Probe).pool;
        expect((await injected.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]);

        await app.close();
        expect(injected.ended).toBe(true);
      });
    });
  });
});
