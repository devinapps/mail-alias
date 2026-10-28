import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const MIGRATION_FILE = '0001_hub_account.sql';

// Ranh giới đã biết của CHECK địa chỉ (DM-01, DM-15): `btrim` của PostgreSQL chỉ cắt dấu cách (U+0020), nên tab, CR,
// LF và NBSP ở đầu hoặc cuối vẫn lọt qua CHECK; hub.address còn không btrim theo đúng chữ của DM-15. Chuẩn hóa thật
// (trim mọi khoảng trắng, lower) thuộc CMP-02 trước khi ghi; CHECK ở DB chỉ là lưới an toàn. Các test "ranh giới đã
// biết" bên dưới ghi lại hành vi hiện tại của DB, không phải hành vi mong muốn.

// Quy ước cho test: dựng địa chỉ lúc chạy từ phần tên và miền .invalid, không viết literal địa chỉ (eslint bỏ qua
// thư mục test, nhưng giữ cùng thói quen với mã thường, SPEC-4/AC-95).
const address = (local: string): string => `${local}@example.invalid`;

interface PgFailure {
  code: string;
  constraint?: string;
}

describe('migration 0001 hub và account (DSN-1/CMP-15)', () => {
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

  const insertHub = async (fields: Record<string, unknown> = {}): Promise<string> => {
    const row = { address: address(`hub${Math.random().toString(36).slice(2)}`), state: 'enabled', ...fields };
    const names = Object.keys(row);
    const result = await query(
      `INSERT INTO hub (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(row),
    );
    return (result.rows[0] as { id: string }).id;
  };

  const insertAccount = async (fields: Record<string, unknown> = {}): Promise<string> => {
    const row = {
      address: address(`a${Math.random().toString(36).slice(2)}`),
      display_name: 'Ten Hien Thi',
      role: 'alias',
      state: 'enabled',
      password_hash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      password_version: 1,
      ...fields,
    };
    const names = Object.keys(row);
    const result = await query(
      `INSERT INTO account (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(row),
    );
    return (result.rows[0] as { id: string }).id;
  };

  const enumLabels = async (typeName: string): Promise<string[]> =>
    (
      await query(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
         WHERE t.typname = $1 ORDER BY e.enumsortorder`,
        [typeName],
      )
    ).rows.map((row: { enumlabel: string }) => row.enumlabel);

  interface ColumnInfo {
    data_type: string;
    is_nullable: string;
    column_default: string | null;
  }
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
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1`,
        [table],
      )
    ).rows
      .map((row: { column_name: string }) => row.column_name)
      .sort();

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    // Chỉ áp tệp 0001, để test không phụ thuộc migration các task khác thêm sau.
    dir = mkdtempSync(join(tmpdir(), 'migration-0001-'));
    copyFileSync(join(MIGRATIONS_DIR, MIGRATION_FILE), join(dir, MIGRATION_FILE));
    expect(await runMigrations(pool, { dir })).toEqual(['0001_hub_account']);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await query('TRUNCATE account, hub');
  });

  it('DM-01..DM-26: chỉ tạo bảng account và hub, đúng các cột của DM, không thêm cột ngoài DM', async () => {
    expect(await columnNames('account')).toEqual(
      [
        'address',
        'disabled_before_move',
        'display_name',
        'hub_id',
        'id',
        'migrated_disabled',
        'must_change_password',
        'password_hash',
        'password_version',
        'role',
        'state',
      ].sort(),
    );
    expect(await columnNames('hub')).toEqual(
      [
        'address',
        'capacity',
        'created_at',
        'gmail_fail_streak',
        'id',
        'retiring',
        'state',
        'stored_load',
        'unreachable_since',
      ].sort(),
    );
  });

  describe('DM-01 account.address', () => {
    it('DM-01: text NOT NULL', async () => {
      expect(await columnOf('account', 'address')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    });

    it('DM-01: UNIQUE, trùng địa chỉ bị từ chối 23505 ở account_address_key', async () => {
      await insertAccount({ address: address('trung') });

      const failure = await failureOf(insertAccount({ address: address('trung') }));

      expect(failure).toMatchObject({ code: '23505', constraint: 'account_address_key' });
    });

    it('DM-01: CHECK address = lower(btrim(address)) từ chối chữ hoa, 23514', async () => {
      const failure = await failureOf(insertAccount({ address: address('Chu.Hoa') }));

      expect(failure).toMatchObject({ code: '23514', constraint: 'account_address_normalized_check' });
    });

    it('DM-01: CHECK address = lower(btrim(address)) từ chối khoảng trắng đầu hoặc cuối, 23514', async () => {
      for (const padded of [` ${address('dau')}`, `${address('cuoi')} `]) {
        expect(await failureOf(insertAccount({ address: padded }))).toMatchObject({
          code: '23514',
          constraint: 'account_address_normalized_check',
        });
      }
    });

    it('DM-01: ranh giới đã biết: btrim chỉ cắt dấu cách nên tab hoặc xuống dòng ở đầu hoặc cuối được DB nhận (CMP-02 lo phần này)', async () => {
      for (const padded of [`\t${address('tab')}`, `${address('lf')}\n`, `${address('cr')}\r`]) {
        await expect(insertAccount({ address: padded })).resolves.toEqual(expect.any(String));
      }
    });

    it('DM-01: địa chỉ đã chuẩn hóa được nhận', async () => {
      await expect(insertAccount({ address: address('chuan.hoa') })).resolves.toEqual(expect.any(String));
    });
  });

  describe('DM-02 account.display_name', () => {
    it('DM-02: text NOT NULL', async () => {
      expect(await columnOf('account', 'display_name')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    });

    it('DM-02: CHECK char_length(btrim) BETWEEN 1 AND 100 từ chối rỗng, chỉ khoảng trắng và dài 101, 23514', async () => {
      for (const name of ['', '   ', 'x'.repeat(101)]) {
        expect(await failureOf(insertAccount({ display_name: name }))).toMatchObject({
          code: '23514',
          constraint: 'account_display_name_length_check',
        });
      }
    });

    it('DM-02: nhận độ dài 1 và 100 (đếm ký tự, không đếm byte)', async () => {
      await expect(insertAccount({ display_name: 'a' })).resolves.toEqual(expect.any(String));
      await expect(insertAccount({ display_name: 'x'.repeat(100) })).resolves.toEqual(expect.any(String));
      await expect(insertAccount({ display_name: 'ế'.repeat(100) })).resolves.toEqual(expect.any(String));
    });
  });

  describe('DM-03 account.role', () => {
    it('DM-03: enum account_role chỉ có alias và admin, không có operator', async () => {
      expect(await enumLabels('account_role')).toEqual(['alias', 'admin']);
    });

    it('DM-03: role NOT NULL kiểu account_role', async () => {
      expect(await columnOf('account', 'role')).toMatchObject({ data_type: 'USER-DEFINED', is_nullable: 'NO' });
    });

    it('DM-03: ghi role operator bị từ chối 22P02', async () => {
      expect(await failureOf(insertAccount({ role: 'operator' }))).toMatchObject({ code: '22P02' });
    });

    it('DM-03: ghi role alias và admin được nhận', async () => {
      await insertAccount({ role: 'alias' });
      await insertAccount({ role: 'admin' });
    });
  });

  describe('DM-04 account.state', () => {
    it('DM-04: enum account_state gồm enabled, disabled, setup_incomplete, cleanup_pending, không có deleted', async () => {
      expect(await enumLabels('account_state')).toEqual(['enabled', 'disabled', 'setup_incomplete', 'cleanup_pending']);
    });

    it('DM-04: state NOT NULL kiểu account_state', async () => {
      expect(await columnOf('account', 'state')).toMatchObject({ data_type: 'USER-DEFINED', is_nullable: 'NO' });
    });

    it('DM-04: ghi state deleted bị từ chối 22P02', async () => {
      expect(await failureOf(insertAccount({ state: 'deleted' }))).toMatchObject({ code: '22P02' });
    });
  });

  describe('DM-05 account.password_hash và password_version', () => {
    it('DM-05: password_hash text NOT NULL, password_version bigint NOT NULL', async () => {
      expect(await columnOf('account', 'password_hash')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
      expect(await columnOf('account', 'password_version')).toMatchObject({ data_type: 'bigint', is_nullable: 'NO' });
    });

    it('DM-05: thiếu password_hash hay password_version bị từ chối 23502', async () => {
      expect(await failureOf(insertAccount({ password_hash: null }))).toMatchObject({ code: '23502' });
      expect(await failureOf(insertAccount({ password_version: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-05: password_version nhận giá trị vượt int4 (bigint)', async () => {
      const id = await insertAccount({ password_version: '9000000000' });

      const row = await query('SELECT password_version FROM account WHERE id = $1', [id]);

      expect(row.rows[0]).toEqual({ password_version: '9000000000' });
    });
  });

  describe('DM-06 account.must_change_password', () => {
    it('DM-06: boolean NOT NULL DEFAULT false', async () => {
      expect(await columnOf('account', 'must_change_password')).toMatchObject({
        data_type: 'boolean',
        is_nullable: 'NO',
        column_default: 'false',
      });
    });

    it('DM-06: không ghi thì mặc định false, ghi NULL bị từ chối 23502', async () => {
      const id = await insertAccount();

      const row = await query('SELECT must_change_password FROM account WHERE id = $1', [id]);

      expect(row.rows[0]).toEqual({ must_change_password: false });
      expect(await failureOf(insertAccount({ must_change_password: null }))).toMatchObject({ code: '23502' });
    });
  });

  describe('DM-07 account.hub_id', () => {
    it('DM-07: uuid NULL', async () => {
      expect(await columnOf('account', 'hub_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'YES' });
    });

    it('DM-07: tài khoản admin không hub được nhận với hub_id NULL', async () => {
      const id = await insertAccount({ role: 'admin', hub_id: null });

      const row = await query('SELECT hub_id FROM account WHERE id = $1', [id]);

      expect(row.rows[0]).toEqual({ hub_id: null });
    });

    it('DM-07: FK hub_id sang hub.id khai báo ON DELETE RESTRICT', async () => {
      const fk = await query(
        `SELECT c.conname, c.confdeltype, c.confrelid::regclass::text AS target
         FROM pg_constraint c WHERE c.conrelid = 'account'::regclass AND c.contype = 'f'`,
      );

      expect(fk.rows).toEqual([{ conname: 'account_hub_id_fkey', confdeltype: 'r', target: 'hub' }]);
    });

    it('DM-07: hub_id không có trong hub bị từ chối 23503', async () => {
      const failure = await failureOf(insertAccount({ hub_id: '00000000-0000-4000-8000-000000000000' }));

      expect(failure).toMatchObject({ code: '23503', constraint: 'account_hub_id_fkey' });
    });

    it('DM-07: xóa hub còn tài khoản trỏ vào bị từ chối 23503, hub và tài khoản còn nguyên', async () => {
      const hubId = await insertHub();
      const accountId = await insertAccount({ hub_id: hubId });

      const failure = await failureOf(query('DELETE FROM hub WHERE id = $1', [hubId]));

      expect(failure).toMatchObject({ code: '23503', constraint: 'account_hub_id_fkey' });
      expect((await query('SELECT 1 FROM hub WHERE id = $1', [hubId])).rowCount).toBe(1);
      expect((await query('SELECT hub_id FROM account WHERE id = $1', [accountId])).rows[0]).toEqual({
        hub_id: hubId,
      });
    });

  });

  describe('DM-15 hub.address, created_at, unreachable_since, gmail_fail_streak', () => {
    it('DM-15: address text NOT NULL', async () => {
      expect(await columnOf('hub', 'address')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
    });

    it('DM-15: address UNIQUE, trùng bị từ chối 23505 ở hub_address_key', async () => {
      await insertHub({ address: address('hubtrung') });

      const failure = await failureOf(insertHub({ address: address('hubtrung') }));

      expect(failure).toMatchObject({ code: '23505', constraint: 'hub_address_key' });
    });

    it('DM-15: CHECK address = lower(address) từ chối chữ hoa, 23514', async () => {
      const failure = await failureOf(insertHub({ address: address('Hub.Hoa') }));

      expect(failure).toMatchObject({ code: '23514', constraint: 'hub_address_lowercase_check' });
    });

    it('DM-15: created_at timestamptz NOT NULL, mặc định là lúc ghi', async () => {
      expect(await columnOf('hub', 'created_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      });
    });

    it('DM-15: unreachable_since timestamptz NULL, mặc định NULL', async () => {
      expect(await columnOf('hub', 'unreachable_since')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      });
    });

    it('DM-15: gmail_fail_streak integer NOT NULL DEFAULT 0', async () => {
      expect(await columnOf('hub', 'gmail_fail_streak')).toMatchObject({
        data_type: 'integer',
        is_nullable: 'NO',
        column_default: '0',
      });
    });

    it('DM-15: không ghi thì gmail_fail_streak là 0, ghi NULL bị từ chối 23502', async () => {
      const id = await insertHub();

      expect((await query('SELECT gmail_fail_streak FROM hub WHERE id = $1', [id])).rows[0]).toEqual({
        gmail_fail_streak: 0,
      });
      expect(await failureOf(insertHub({ gmail_fail_streak: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-15: hub.address NULL bị từ chối 23502', async () => {
      expect(await failureOf(insertHub({ address: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-15: ranh giới đã biết: hub.address không btrim theo đúng DM-15, khoảng trắng đầu hoặc cuối được DB nhận', async () => {
      await expect(insertHub({ address: ` ${address('hubcach')} ` })).resolves.toEqual(expect.any(String));
    });

    it('DM-15: hub.id và account.id: uuid PRIMARY KEY có default, hai insert không chỉ định id ra hai id khác nhau', async () => {
      for (const table of ['hub', 'account']) {
        expect(await columnOf(table, 'id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
        expect((await columnOf(table, 'id'))?.column_default).toMatch(/gen_random_uuid\(\)/);
        const pk = await query(
          `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY (i.indkey)
           WHERE i.indrelid = $1::regclass AND i.indisprimary`,
          [table],
        );
        expect(pk.rows).toEqual([{ attname: 'id' }]);
      }
      const hubs = [await insertHub(), await insertHub()];
      const accounts = [await insertAccount(), await insertAccount()];
      expect(hubs[0]).not.toBe(hubs[1]);
      expect(accounts[0]).not.toBe(accounts[1]);
    });
  });

  describe('DM-16 hub.capacity', () => {
    it('DM-16: smallint NOT NULL DEFAULT 30', async () => {
      expect(await columnOf('hub', 'capacity')).toMatchObject({
        data_type: 'smallint',
        is_nullable: 'NO',
        column_default: '30',
      });
    });

    it('DM-16: không ghi thì capacity là 30', async () => {
      const id = await insertHub();

      expect((await query('SELECT capacity FROM hub WHERE id = $1', [id])).rows[0]).toEqual({ capacity: 30 });
    });

    it('DM-16: CHECK 1..30 từ chối 0, 31 và âm, 23514', async () => {
      for (const capacity of [0, 31, -1]) {
        expect(await failureOf(insertHub({ capacity }))).toMatchObject({
          code: '23514',
          constraint: 'hub_capacity_range_check',
        });
      }
    });

    it('DM-16: nhận biên 1 và 30', async () => {
      await insertHub({ capacity: 1 });
      await insertHub({ capacity: 30 });
    });
  });

  describe('DM-17 hub.state', () => {
    it('DM-17: enum hub_state gồm enabled và disabled', async () => {
      expect(await enumLabels('hub_state')).toEqual(['enabled', 'disabled']);
    });

    it('DM-17: state NOT NULL kiểu hub_state', async () => {
      expect(await columnOf('hub', 'state')).toMatchObject({ data_type: 'USER-DEFINED', is_nullable: 'NO' });
    });

    it('DM-17: giá trị ngoài enum bị từ chối 22P02, enabled và disabled được nhận', async () => {
      expect(await failureOf(insertHub({ state: 'retired' }))).toMatchObject({ code: '22P02' });
      await insertHub({ state: 'enabled' });
      await insertHub({ state: 'disabled' });
    });
  });

  describe('DM-18 hub.stored_load', () => {
    it('DM-18: integer NOT NULL DEFAULT 0', async () => {
      expect(await columnOf('hub', 'stored_load')).toMatchObject({
        data_type: 'integer',
        is_nullable: 'NO',
        column_default: '0',
      });
    });

    it('DM-18: không ghi thì stored_load là 0, ghi NULL bị từ chối 23502', async () => {
      const id = await insertHub();

      expect((await query('SELECT stored_load FROM hub WHERE id = $1', [id])).rows[0]).toEqual({ stored_load: 0 });
      expect(await failureOf(insertHub({ stored_load: null }))).toMatchObject({ code: '23502' });
    });
  });

  describe('DM-24 account.migrated_disabled', () => {
    it('DM-24: boolean NOT NULL DEFAULT false', async () => {
      expect(await columnOf('account', 'migrated_disabled')).toMatchObject({
        data_type: 'boolean',
        is_nullable: 'NO',
        column_default: 'false',
      });
    });

    it('DM-24: không ghi thì false, ghi NULL bị từ chối 23502', async () => {
      const id = await insertAccount();

      expect((await query('SELECT migrated_disabled FROM account WHERE id = $1', [id])).rows[0]).toEqual({
        migrated_disabled: false,
      });
      expect(await failureOf(insertAccount({ migrated_disabled: null }))).toMatchObject({ code: '23502' });
    });
  });

  describe('DM-25 account.disabled_before_move', () => {
    it('DM-25: boolean NOT NULL DEFAULT false', async () => {
      expect(await columnOf('account', 'disabled_before_move')).toMatchObject({
        data_type: 'boolean',
        is_nullable: 'NO',
        column_default: 'false',
      });
    });

    it('DM-25: không ghi thì false, ghi NULL bị từ chối 23502', async () => {
      const id = await insertAccount();

      expect((await query('SELECT disabled_before_move FROM account WHERE id = $1', [id])).rows[0]).toEqual({
        disabled_before_move: false,
      });
      expect(await failureOf(insertAccount({ disabled_before_move: null }))).toMatchObject({ code: '23502' });
    });
  });

  describe('DM-26 hub.retiring', () => {
    it('DM-26: boolean NOT NULL DEFAULT false', async () => {
      expect(await columnOf('hub', 'retiring')).toMatchObject({
        data_type: 'boolean',
        is_nullable: 'NO',
        column_default: 'false',
      });
    });

    it('DM-26: không ghi thì false, ghi NULL bị từ chối 23502', async () => {
      const id = await insertHub();

      expect((await query('SELECT retiring FROM hub WHERE id = $1', [id])).rows[0]).toEqual({ retiring: false });
      expect(await failureOf(insertHub({ retiring: null }))).toMatchObject({ code: '23502' });
    });
  });
});
