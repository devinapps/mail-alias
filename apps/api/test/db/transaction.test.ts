import 'reflect-metadata';
import { Inject, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Client, Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DbModule, PG_POOL } from '../../src/db/db.module';
import { createPool, createPoolFromEnv } from '../../src/db/pool';
import {
  advisoryXactLock,
  LockBusyError,
  selectForUpdate,
  withSessionAdvisoryLock,
  withTransaction,
} from '../../src/db/transaction';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('pool, giao dịch và khóa (DSN-1/CMP-15)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let admin: Client;

  const advisoryLockCount = async (): Promise<number> =>
    Number(
      (await admin.query<{ n: string }>("SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory'")).rows[0]?.n,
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

    it('từ chối câu SELECT đã có FOR UPDATE hay FOR SHARE', async () => {
      await expect(
        withTransaction(pool, (tx) => selectForUpdate(tx, 'SELECT id FROM item FOR UPDATE')),
      ).rejects.toThrow('selectForUpdate tự thêm FOR UPDATE, câu truy vấn không được có sẵn FOR UPDATE hay FOR SHARE');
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
      const sacrificial = createPool(database.connectionUri, { max: 1 });
      let finish!: () => void;
      const hold = new Promise<void>((resolve) => (finish = resolve));
      const running = withSessionAdvisoryLock(sacrificial, 'addr:dead@example.test', () => hold);
      for (let attempt = 0; attempt < 200 && (await advisoryLockCount()) === 0; attempt += 1) await sleep(25);
      expect(await advisoryLockCount()).toBe(1);

      await admin.query(
        "SELECT pg_terminate_backend(pid) FROM pg_locks WHERE locktype = 'advisory' AND granted",
      );
      for (let attempt = 0; attempt < 200 && (await advisoryLockCount()) !== 0; attempt += 1) await sleep(25);
      expect(await advisoryLockCount()).toBe(0);

      finish();
      // Kết nối đã chết nên bước nhả khóa lỗi; withSessionAdvisoryLock vẫn phải kết thúc, không treo.
      await running.catch(() => undefined);
      await sacrificial.end();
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
