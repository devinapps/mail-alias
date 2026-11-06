import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 300_000;
const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

// Dựng địa chỉ lúc chạy, không viết literal địa chỉ (SPEC-4/AC-95).
const address = (local: string): string => `${local}@example.invalid`;

interface PgFailure {
  code: string;
  constraint?: string;
}

const TABLES = ['alias_drive_root', 'drive_star', 'drive_upload_session'] as const;
type Table = (typeof TABLES)[number];

// Chỉ áp dụng 0001 (account) và 0042 để test không phụ thuộc migration khác.
describe('migration 0042 drive (DSN-3/DM-01, DM-08, DM-14)', () => {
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

  const columns = async (table: string): Promise<Array<[string, string, string, string | null]>> =>
    (
      await query(
        `SELECT column_name, udt_name, is_nullable, column_default
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      )
    ).rows.map((r: { column_name: string; udt_name: string; is_nullable: string; column_default: string | null }) => [
      r.column_name,
      r.udt_name,
      r.is_nullable,
      r.column_default,
    ]);

  const primaryKey = async (table: string): Promise<string[]> =>
    (
      await query(
        `SELECT a.attname FROM pg_constraint c
           CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
          WHERE c.contype = 'p' AND c.conrelid = $1::regclass ORDER BY k.ord`,
        [table],
      )
    ).rows.map((row: { attname: string }) => row.attname);

  const foreignKeys = async (table: string): Promise<unknown[]> =>
    (
      await query(
        `SELECT c.conname AS name, c.confrelid::regclass::text AS target, l.attname AS local_column,
                r.attname AS referenced_column, c.confdeltype AS on_delete
           FROM pg_constraint c
           JOIN pg_attribute l ON l.attrelid = c.conrelid AND l.attnum = c.conkey[1]
           JOIN pg_attribute r ON r.attrelid = c.confrelid AND r.attnum = c.confkey[1]
          WHERE c.contype = 'f' AND c.conrelid = $1::regclass`,
        [table],
      )
    ).rows;

  const enumLabels = async (type: string): Promise<string[]> =>
    (
      await query(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = $1 ORDER BY e.enumsortorder`,
        [type],
      )
    ).rows.map((row: { enumlabel: string }) => row.enumlabel);

  const indexes = async (table: string): Promise<string[]> =>
    (
      await query(
        `SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = $1 AND indexname NOT LIKE '%_pkey'
          ORDER BY indexname`,
        [table],
      )
    ).rows.map((row: { indexdef: string }) => row.indexdef);

  const insertRow = async (table: string, fields: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const names = Object.keys(fields);
    const result = await query(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
      Object.values(fields),
    );
    return result.rows[0] as Record<string, unknown>;
  };

  const insertAccount = async (): Promise<string> =>
    (
      await insertRow('account', {
        address: address(`a${Math.random().toString(36).slice(2)}`),
        display_name: 'Ten Hien Thi',
        role: 'alias',
        state: 'enabled',
        password_hash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        password_version: 1,
      })
    ).id as string;

  const rowOf: Record<Table, (account: string) => Record<string, unknown>> = {
    alias_drive_root: (account) => ({
      account_id: account,
      folder_id: 'folder-0001',
    }),
    drive_star: (account) => ({ account_id: account, file_id: 'file-0001' }),
    drive_upload_session: (account) => ({
      account_id: account,
      folder_id: 'folder-0001',
      name: 'bao-cao.pdf',
      declared_size: '1048576',
      status: 'open',
    }),
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0042-'));
    for (const file of ['0001_hub_account.sql', '0042_drive.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    // Dấu ? để lỗi gốc của beforeAll không bị che bởi lỗi ở đây.
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await query(`TRUNCATE ${TABLES.join(', ')}, account, hub CASCADE`);
  });

  it('DM-01, DM-08, DM-14: áp dụng tệp 0042_drive', async () => {
    const applied = await query('SELECT version, name FROM schema_migration ORDER BY version');
    expect(applied.rows).toEqual([
      { version: '0001', name: 'hub_account' },
      { version: '0042', name: 'drive' },
    ]);
  });

  it('DM-01: alias_drive_root đúng cột, khóa chính account_id', async () => {
    expect(await columns('alias_drive_root')).toEqual([
      ['account_id', 'uuid', 'NO', null],
      ['folder_id', 'text', 'NO', null],
      ['created_at', 'timestamptz', 'NO', 'now()'],
    ]);
    expect(await primaryKey('alias_drive_root')).toEqual(['account_id']);
  });

  it('DM-08: drive_star đúng cột, khóa chính (account_id, file_id), chỉ mục (account_id, created_at desc)', async () => {
    expect(await columns('drive_star')).toEqual([
      ['account_id', 'uuid', 'NO', null],
      ['file_id', 'text', 'NO', null],
      ['created_at', 'timestamptz', 'NO', 'now()'],
    ]);
    expect(await primaryKey('drive_star')).toEqual(['account_id', 'file_id']);
    expect(await indexes('drive_star')).toEqual([
      'CREATE INDEX drive_star_account_id_created_at_idx ON public.drive_star USING btree (account_id, created_at DESC)',
    ]);
  });

  it('DM-14: drive_upload_session đúng cột, khóa chính id, chỉ mục (account_id, status, created_at)', async () => {
    expect(await columns('drive_upload_session')).toEqual([
      ['id', 'uuid', 'NO', 'gen_random_uuid()'],
      ['account_id', 'uuid', 'NO', null],
      ['folder_id', 'text', 'NO', null],
      ['name', 'text', 'NO', null],
      ['declared_size', 'int8', 'NO', null],
      ['file_id', 'text', 'YES', null],
      ['status', 'drive_upload_session_status', 'NO', null],
      ['created_at', 'timestamptz', 'NO', 'now()'],
    ]);
    expect(await primaryKey('drive_upload_session')).toEqual(['id']);
    expect(await indexes('drive_upload_session')).toEqual([
      'CREATE INDEX drive_upload_session_account_id_status_created_at_idx ON public.drive_upload_session USING btree (account_id, status, created_at)',
    ]);
  });

  it.each(TABLES)('DM-01, DM-08, DM-14: %s.account_id trỏ tới account, ON DELETE CASCADE', async (table) => {
    expect(await foreignKeys(table)).toEqual([
      {
        name: `${table}_account_id_fkey`,
        target: 'account',
        local_column: 'account_id',
        referenced_column: 'id',
        on_delete: 'c',
      },
    ]);
    const failure = await failureOf(insertRow(table, rowOf[table](MISSING_UUID)));
    expect(failure).toMatchObject({
      code: '23503',
      constraint: `${table}_account_id_fkey`,
    });
  });

  it.each(TABLES)('DM-01, DM-08, DM-14: xóa account xóa dòng %s của nó, dòng account khác còn', async (table) => {
    const [gone, kept] = [await insertAccount(), await insertAccount()];
    await insertRow(table, rowOf[table](gone));
    await insertRow(table, rowOf[table](kept));
    await query('DELETE FROM account WHERE id = $1', [gone]);
    expect((await query(`SELECT account_id FROM ${table}`)).rows).toEqual([{ account_id: kept }]);
  });

  it.each(['alias_drive_root', 'drive_star'] as const)('DM-01, DM-08: %s trùng khóa chính bị từ chối (23505)', async (table) => {
    const account = await insertAccount();
    await insertRow(table, rowOf[table](account));
    const failure = await failureOf(insertRow(table, rowOf[table](account)));
    expect(failure).toMatchObject({
      code: '23505',
      constraint: `${table}_pkey`,
    });
  });

  it('DM-14: status là enum open, done, failed; giá trị khác bị từ chối (22P02)', async () => {
    expect(await enumLabels('drive_upload_session_status')).toEqual(['open', 'done', 'failed']);
    const account = await insertAccount();
    const row = { ...rowOf.drive_upload_session(account), status: 'expired' };
    expect((await failureOf(insertRow('drive_upload_session', row))).code).toBe('22P02');
  });

  it('DM-14: file_id để trống được; declared_size bắt buộc (23502); hai phiên có id riêng', async () => {
    const account = await insertAccount();
    const missing = {
      ...rowOf.drive_upload_session(account),
      declared_size: null,
    };
    expect((await failureOf(insertRow('drive_upload_session', missing))).code).toBe('23502');
    const first = await insertRow('drive_upload_session', rowOf.drive_upload_session(account));
    const second = await insertRow('drive_upload_session', {
      ...rowOf.drive_upload_session(account),
      file_id: 'file-0002',
      status: 'done',
    });
    expect(first.file_id).toBeNull();
    expect(first.id).not.toEqual(second.id);
  });
});
