import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
// Test chỉ áp tệp 0001 (bảng account cho FK) và 0002, không phụ thuộc migration các task khác.
const MIGRATION_FILES = ['0001_hub_account.sql', '0002_session_login.sql'];

// Quy ước cho test: dựng địa chỉ lúc chạy từ phần tên và miền .invalid, không viết literal địa chỉ (SPEC-4/AC-95).
const address = (local: string): string => `${local}@example.invalid`;

// SHA-256 của token, đúng thứ DB được phép giữ (DSN-1/DM-08).
const tokenHash = (token: string): Buffer => createHash('sha256').update(token).digest();

interface PgFailure {
  code: string;
  constraint?: string;
}

interface ColumnInfo {
  data_type: string;
  is_nullable: string;
  column_default: string | null;
}

describe('migration 0002 phiên và khóa đăng nhập (DSN-1/DM-08..DM-11)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  const query = (sql: string, params: unknown[] = []) => pool.query(sql, params);
  const failureOf = async (run: Promise<unknown>): Promise<PgFailure> => {
    try {
      await run;
    } catch (error) {
      return error as PgFailure;
    }
    throw new Error('câu lệnh lẽ ra phải bị DB từ chối nhưng đã thành công');
  };

  const insertAccount = async (): Promise<string> => {
    const result = await query(
      `INSERT INTO account (address, display_name, role, state, password_hash, password_version)
       VALUES ($1, 'Ten Hien Thi', 'alias', 'enabled', '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', 1) RETURNING id`,
      [address(`a${Math.random().toString(36).slice(2)}`)],
    );
    return (result.rows[0] as { id: string }).id;
  };

  const insertSession = (fields: Record<string, unknown>) => {
    const row = { token_hash: tokenHash(`t${Math.random()}`), expires_at: new Date(Date.now() + 86_400_000), ...fields };
    const names = Object.keys(row);
    return query(
      `INSERT INTO session (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row),
    );
  };

  const insertFailure = (fields: Record<string, unknown>) => {
    const row = { account_key: address('khoa'), source_key: '203.0.113.7', at: new Date(), ...fields };
    const names = Object.keys(row);
    return query(
      `INSERT INTO login_failure (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row),
    );
  };

  const insertLock = (fields: Record<string, unknown>) => {
    const row = {
      scope: 'account',
      key: address('khoa'),
      locked_at: new Date(),
      locked_until: new Date(Date.now() + 900_000),
      ...fields,
    };
    const names = Object.keys(row);
    return query(
      `INSERT INTO login_lock (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
      Object.values(row),
    );
  };

  const columnOf = async (table: string, column: string): Promise<ColumnInfo | undefined> =>
    (
      await query(
        `SELECT data_type, is_nullable, column_default FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
        [table, column],
      )
    ).rows[0] as ColumnInfo | undefined;

  const columnNames = async (table: string): Promise<string[]> =>
    (
      await query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
        [table],
      )
    ).rows
      .map((row: { column_name: string }) => row.column_name)
      .sort();

  const primaryKey = async (table: string): Promise<{ name: string; columns: string[] }> => {
    const rows = (
      await query(
        `SELECT c.conname, a.attname FROM pg_constraint c
         JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
         WHERE c.conrelid = $1::regclass AND c.contype = 'p' ORDER BY array_position(c.conkey, a.attnum)`,
        [table],
      )
    ).rows as { conname: string; attname: string }[];
    return { name: rows[0]?.conname ?? '', columns: rows.map((row) => row.attname) };
  };

  const foreignKeys = async (table: string) =>
    (
      await query(
        `SELECT conname, confdeltype, confrelid::regclass::text AS target FROM pg_constraint
         WHERE conrelid = $1::regclass AND contype = 'f'`,
        [table],
      )
    ).rows;

  interface IndexInfo {
    name: string;
    columns: string[];
    unique: boolean;
  }
  // Index phụ của bảng (không tính khóa chính): tên, cột theo đúng thứ tự trong index, và có UNIQUE hay không.
  const secondaryIndexes = async (table: string): Promise<IndexInfo[]> =>
    (
      await query(
        `SELECT c.relname AS name, i.indisunique AS "unique",
                array_agg(a.attname::text ORDER BY k.ord) AS columns
         FROM pg_index i
         JOIN pg_class c ON c.oid = i.indexrelid
         CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
         WHERE i.indrelid = $1::regclass AND NOT i.indisprimary
         GROUP BY c.relname, i.indisunique ORDER BY c.relname`,
        [table],
      )
    ).rows as IndexInfo[];

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0002-'));
    for (const file of MIGRATION_FILES) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    expect(await runMigrations(pool, { dir })).toEqual(['0001_hub_account', '0002_session_login']);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await query('TRUNCATE session, login_failure, login_lock, login_account_reset, account, hub CASCADE');
  });

  it('DM-08..DM-11: thêm đúng bốn bảng session, login_failure, login_lock, login_account_reset, đúng các cột của DM', async () => {
    expect(await columnNames('session')).toEqual(['account_id', 'created_at', 'expires_at', 'token_hash']);
    expect(await columnNames('login_failure')).toEqual(['account_key', 'at', 'id', 'source_key']);
    expect(await columnNames('login_lock')).toEqual(['key', 'locked_at', 'locked_until', 'scope']);
    expect(await columnNames('login_account_reset')).toEqual(['account_key', 'reset_at']);
  });

  describe('DM-08 session.token_hash', () => {
    it('DM-08: bytea NOT NULL, khóa chính duy nhất của session', async () => {
      expect(await columnOf('session', 'token_hash')).toMatchObject({ data_type: 'bytea', is_nullable: 'NO' });
      expect(await primaryKey('session')).toEqual({ name: 'session_pkey', columns: ['token_hash'] });
    });

    it('DM-08: trùng băm token bị từ chối 23505 ở session_pkey', async () => {
      const accountId = await insertAccount();
      const hash = tokenHash('trung');
      await insertSession({ token_hash: hash, account_id: accountId });

      const failure = await failureOf(insertSession({ token_hash: hash, account_id: accountId }));

      expect(failure).toMatchObject({ code: '23505', constraint: 'session_pkey' });
    });

    it('DM-08: thiếu token_hash bị từ chối 23502', async () => {
      const accountId = await insertAccount();

      expect(await failureOf(insertSession({ token_hash: null, account_id: accountId }))).toMatchObject({
        code: '23502',
      });
    });

    it('DM-08: DB chỉ có cột băm, không có cột nào giữ token gốc', async () => {
      const names = await columnNames('session');

      expect(names.filter((name) => /token/.test(name))).toEqual(['token_hash']);
    });

    it('DM-08: bytea round-trip, đọc lại đúng byte đã ghi (DB không ép độ dài băm)', async () => {
      const accountId = await insertAccount();
      const hash = tokenHash('doc-lai');
      await insertSession({ token_hash: hash, account_id: accountId });

      const row = await query('SELECT token_hash FROM session WHERE account_id = $1', [accountId]);

      expect((row.rows[0] as { token_hash: Buffer }).token_hash.equals(hash)).toBe(true);
    });
  });

  describe('DM-09 session.account_id và created_at', () => {
    it('DM-09: account_id uuid NOT NULL', async () => {
      expect(await columnOf('session', 'account_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect(await failureOf(insertSession({ account_id: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-09: FK account_id sang account.id khai báo ON DELETE CASCADE', async () => {
      expect(await foreignKeys('session')).toEqual([
        { conname: 'session_account_id_fkey', confdeltype: 'c', target: 'account' },
      ]);
    });

    it('DM-09: account_id không có trong account bị từ chối 23503', async () => {
      const failure = await failureOf(insertSession({ account_id: '00000000-0000-4000-8000-000000000000' }));

      expect(failure).toMatchObject({ code: '23503', constraint: 'session_account_id_fkey' });
    });

    it('DM-09: xóa cứng tài khoản xóa theo mọi phiên của nó, phiên tài khoản khác còn nguyên', async () => {
      const gone = await insertAccount();
      const kept = await insertAccount();
      await insertSession({ account_id: gone });
      await insertSession({ account_id: gone });
      await insertSession({ account_id: kept });

      await query('DELETE FROM account WHERE id = $1', [gone]);

      const rows = await query('SELECT account_id FROM session');
      expect(rows.rows).toEqual([{ account_id: kept }]);
    });

    it('DM-09: created_at timestamptz NOT NULL, mặc định là lúc ghi', async () => {
      expect(await columnOf('session', 'created_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      });
    });

    it('DM-09: index session_account_id_idx trên account_id, không UNIQUE (một tài khoản nhiều phiên)', async () => {
      expect(await secondaryIndexes('session')).toContainEqual({
        name: 'session_account_id_idx',
        columns: ['account_id'],
        unique: false,
      });
    });
  });

  describe('DM-10 session.expires_at', () => {
    it('DM-10: timestamptz NOT NULL, không có mặc định (ứng dụng tính created_at + SESSION_TTL)', async () => {
      expect(await columnOf('session', 'expires_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      });
    });

    it('DM-10: thiếu expires_at bị từ chối 23502', async () => {
      const accountId = await insertAccount();

      expect(await failureOf(insertSession({ account_id: accountId, expires_at: null }))).toMatchObject({
        code: '23502',
      });
    });

    it('DM-10: index session_expires_at_idx trên expires_at cho job dọn, không UNIQUE', async () => {
      expect(await secondaryIndexes('session')).toContainEqual({
        name: 'session_expires_at_idx',
        columns: ['expires_at'],
        unique: false,
      });
    });

    it('DM-10: session chỉ có hai index phụ, trên account_id và expires_at', async () => {
      expect((await secondaryIndexes('session')).map((index) => index.name)).toEqual([
        'session_account_id_idx',
        'session_expires_at_idx',
      ]);
    });
  });

  describe('DM-11 login_failure', () => {
    it('DM-11: id có khóa chính và tự sinh, hai dòng ra hai id khác nhau', async () => {
      expect(await primaryKey('login_failure')).toEqual({ name: 'login_failure_pkey', columns: ['id'] });
      expect(await columnOf('login_failure', 'id')).toMatchObject({ is_nullable: 'NO' });
      await insertFailure({});
      await insertFailure({});

      const ids = (await query('SELECT id FROM login_failure')).rows as { id: string }[];

      expect(ids).toHaveLength(2);
      expect(ids[0]?.id).not.toBe(ids[1]?.id);
    });

    it('DM-11: account_key text NULL, địa chỉ hoặc mật khẩu rỗng ghi account_key NULL được nhận', async () => {
      expect(await columnOf('login_failure', 'account_key')).toMatchObject({ data_type: 'text', is_nullable: 'YES' });

      await insertFailure({ account_key: null });

      expect((await query('SELECT account_key FROM login_failure')).rows).toEqual([{ account_key: null }]);
    });

    it('DM-11: source_key text NOT NULL, thiếu bị từ chối 23502', async () => {
      expect(await columnOf('login_failure', 'source_key')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
      expect(await failureOf(insertFailure({ source_key: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-11: at timestamptz NOT NULL, thiếu bị từ chối 23502 (RZ-12 luôn ghi at = $t)', async () => {
      expect(await columnOf('login_failure', 'at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      });
      expect(await failureOf(insertFailure({ at: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-11: không có khóa ngoại, địa chỉ không tồn tại trong account vẫn được ghi', async () => {
      expect(await foreignKeys('login_failure')).toEqual([]);

      await insertFailure({ account_key: address('khong.ton.tai') });

      expect((await query('SELECT count(*)::int AS n FROM login_failure')).rows).toEqual([{ n: 1 }]);
    });

    it('DM-11: index login_failure_account_key_at_idx (account_key, at), không UNIQUE, cho bộ đếm theo tài khoản (RZ-12)', async () => {
      expect(await secondaryIndexes('login_failure')).toContainEqual({
        name: 'login_failure_account_key_at_idx',
        columns: ['account_key', 'at'],
        unique: false,
      });
    });

    it('DM-11: index login_failure_source_key_at_idx (source_key, at), không UNIQUE, cho bộ đếm theo nguồn (RZ-12)', async () => {
      expect(await secondaryIndexes('login_failure')).toContainEqual({
        name: 'login_failure_source_key_at_idx',
        columns: ['source_key', 'at'],
        unique: false,
      });
    });

    it('DM-11: login_failure chỉ có hai index phụ đó', async () => {
      expect((await secondaryIndexes('login_failure')).map((index) => index.name)).toEqual([
        'login_failure_account_key_at_idx',
        'login_failure_source_key_at_idx',
      ]);
    });

    it('DM-11: nhiều lần thất bại của cùng địa chỉ và nguồn đều được ghi (không UNIQUE)', async () => {
      await insertFailure({});
      await insertFailure({});
      await insertFailure({});

      expect((await query('SELECT count(*)::int AS n FROM login_failure')).rows).toEqual([{ n: 3 }]);
    });
  });

  describe('DM-11 login_lock', () => {
    it('DM-11: scope text NOT NULL, chỉ nhận account và source, giá trị khác bị từ chối 23514', async () => {
      expect(await columnOf('login_lock', 'scope')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
      await insertLock({ scope: 'account' });
      await insertLock({ scope: 'source', key: '203.0.113.7' });

      for (const scope of ['ip', 'Account', '', 'global']) {
        expect(await failureOf(insertLock({ scope }))).toMatchObject({
          code: '23514',
          constraint: 'login_lock_scope_check',
        });
      }
    });

    it('DM-11: CHECK login_lock_scope_check chỉ liệt kê đúng hai giá trị account và source', async () => {
      const definition = (
        await query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'login_lock_scope_check'`)
      ).rows[0] as { def: string };

      const values = [...definition.def.matchAll(/'([^']*)'::text/g)].map((match) => match[1]).sort();

      expect(values).toEqual(['account', 'source']);
    });

    it('DM-11: key, locked_at, locked_until đều NOT NULL, thiếu bị từ chối 23502', async () => {
      expect(await columnOf('login_lock', 'key')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
      expect(await columnOf('login_lock', 'locked_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
      });
      expect(await columnOf('login_lock', 'locked_until')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
      });
      for (const field of ['key', 'locked_at', 'locked_until']) {
        expect(await failureOf(insertLock({ [field]: null }))).toMatchObject({ code: '23502' });
      }
    });

    it('DM-11: khóa chính (scope, key), trùng cặp bị từ chối 23505 ở login_lock_pkey', async () => {
      expect(await primaryKey('login_lock')).toEqual({ name: 'login_lock_pkey', columns: ['scope', 'key'] });
      await insertLock({ scope: 'account', key: address('khoa') });

      const failure = await failureOf(insertLock({ scope: 'account', key: address('khoa') }));

      expect(failure).toMatchObject({ code: '23505', constraint: 'login_lock_pkey' });
    });

    it('DM-11: cùng key khác scope là hai khóa riêng, nhận được', async () => {
      await insertLock({ scope: 'account', key: 'dung-chung' });
      await insertLock({ scope: 'source', key: 'dung-chung' });

      expect((await query('SELECT count(*)::int AS n FROM login_lock')).rows).toEqual([{ n: 2 }]);
    });

    it('DM-11: không có khóa ngoại, khóa theo địa chỉ không tồn tại vẫn được ghi', async () => {
      expect(await foreignKeys('login_lock')).toEqual([]);

      await insertLock({ scope: 'account', key: address('khong.ton.tai') });
    });
  });

  describe('DM-11 login_account_reset', () => {
    it('DM-11: account_key text khóa chính, reset_at timestamptz NOT NULL', async () => {
      expect(await columnOf('login_account_reset', 'account_key')).toMatchObject({
        data_type: 'text',
        is_nullable: 'NO',
      });
      expect(await columnOf('login_account_reset', 'reset_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
      });
      expect(await primaryKey('login_account_reset')).toEqual({
        name: 'login_account_reset_pkey',
        columns: ['account_key'],
      });
    });

    it('DM-11: trùng account_key bị từ chối 23505 ở login_account_reset_pkey, UPSERT đặt lại reset_at', async () => {
      await query(`INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, now())`, [address('khoa')]);

      const failure = await failureOf(
        query(`INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, now())`, [address('khoa')]),
      );
      await query(
        `INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, now() + interval '1 minute')
         ON CONFLICT (account_key) DO UPDATE SET reset_at = EXCLUDED.reset_at`,
        [address('khoa')],
      );

      expect(failure).toMatchObject({ code: '23505', constraint: 'login_account_reset_pkey' });
      expect((await query('SELECT count(*)::int AS n FROM login_account_reset')).rows).toEqual([{ n: 1 }]);
    });

    it('DM-11: thiếu reset_at bị từ chối 23502', async () => {
      const failure = await failureOf(
        query(`INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, NULL)`, [address('khoa')]),
      );

      expect(failure).toMatchObject({ code: '23502' });
    });

    it('DM-11: không có khóa ngoại, địa chỉ không tồn tại vẫn được ghi', async () => {
      expect(await foreignKeys('login_account_reset')).toEqual([]);

      await query(`INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, now())`, [
        address('khong.ton.tai'),
      ]);
    });
  });

  it('DM-11: xóa tài khoản không đụng login_failure, login_lock, login_account_reset (ba bảng không có FK)', async () => {
    const accountId = await insertAccount();
    const key = (await query('SELECT address FROM account WHERE id = $1', [accountId])).rows[0] as { address: string };
    await insertFailure({ account_key: key.address });
    await insertLock({ key: key.address });
    await query(`INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, now())`, [key.address]);

    await query('DELETE FROM account WHERE id = $1', [accountId]);

    for (const table of ['login_failure', 'login_lock', 'login_account_reset']) {
      expect((await query(`SELECT count(*)::int AS n FROM ${table}`)).rows).toEqual([{ n: 1 }]);
    }
  });
});
