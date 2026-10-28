import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;

// Quy ước cho test: dựng địa chỉ lúc chạy, không viết literal địa chỉ (SPEC-4/AC-95).
const address = (local: string): string => `${local}@example.invalid`;

interface ColumnRow {
  column_name: string;
  udt_name: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
}

interface PgFailure {
  code: string;
  constraint?: string;
}

interface ForeignKeyRow {
  name: string;
  target: string;
  local_column: string;
  referenced_column: string;
  on_delete: string;
}

const STAGED_FILE_VALUES = {
  original_name: 'bao-cao.pdf',
  size: 1024,
  content_type: 'application/pdf',
  disk_path: '/var/lib/mail/staging/0001',
  draft_id: 'draft-1',
};

const IMPORT_RUN_VALUES = {
  kind: 'import',
  source: 'nguon-hop-thu',
  dry_run: false,
  status: 'running',
};

// Chỉ áp dụng 0001 (cho khóa ngoại tới account) và 0006 (chép sang thư mục riêng) để test không phụ thuộc migration khác.
describe('migration 0006 nhập thư và tệp tạm (DSN-1/DM-31, DSN-1/DM-33)', () => {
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

  const columns = async (table: string): Promise<ColumnRow[]> =>
    (
      await query(
        `SELECT column_name, udt_name, is_nullable, column_default
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      )
    ).rows as ColumnRow[];

  const column = async (table: string, name: string): Promise<ColumnRow> => {
    const found = (await columns(table)).find((row) => row.column_name === name);
    if (!found) throw new Error(`Không có cột ${table}.${name}`);
    return found;
  };

  // Danh sách khóa ngoại đi ra từ một bảng, đọc từ pg_constraint.
  const foreignKeys = async (table: string): Promise<ForeignKeyRow[]> =>
    (
      await query(
        `SELECT c.conname AS name, c.confrelid::regclass::text AS target, l.attname AS local_column,
                r.attname AS referenced_column, c.confdeltype AS on_delete
           FROM pg_constraint c
           JOIN pg_attribute l ON l.attrelid = c.conrelid AND l.attnum = c.conkey[1]
           JOIN pg_attribute r ON r.attrelid = c.confrelid AND r.attnum = c.confkey[1]
          WHERE c.contype = 'f' AND c.conrelid = $1::regclass
          ORDER BY c.conname`,
        [table],
      )
    ).rows as ForeignKeyRow[];

  const primaryKey = async (table: string): Promise<string[]> =>
    (
      await query(
        `SELECT a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'p' AND c.conrelid = $1::regclass ORDER BY a.attname`,
        [table],
      )
    ).rows.map((row: { attname: string }) => row.attname);

  // Chỉ mục ngoài khóa chính: mọi cột theo đúng thứ tự trong chỉ mục, và có UNIQUE hay không.
  const secondaryIndexes = async (table: string): Promise<{ columns: string[]; unique: boolean }[]> =>
    (
      await query(
        `SELECT array_agg(a.attname::text ORDER BY k.ord) AS columns, i.indisunique AS unique
           FROM pg_index i
           CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
          WHERE i.indrelid = $1::regclass AND NOT i.indisprimary
          GROUP BY i.indexrelid, i.indisunique ORDER BY array_agg(a.attname::text ORDER BY k.ord)`,
        [table],
      )
    ).rows as { columns: string[]; unique: boolean }[];

  const insertRow = async (table: string, fields: Record<string, unknown>): Promise<string> => {
    const names = Object.keys(fields);
    const result = await query(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
      Object.values(fields),
    );
    return (result.rows[0] as { id?: string }).id ?? '';
  };

  const insertAccount = (): Promise<string> =>
    insertRow('account', {
      address: address(`a${Math.random().toString(36).slice(2)}`),
      display_name: 'Ten Hien Thi',
      role: 'alias',
      state: 'enabled',
      password_hash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      password_version: 1,
    });

  const insertStaged = async (alias: string, overrides: Record<string, unknown> = {}): Promise<string> =>
    insertRow('staged_file', { alias_id: alias, ...STAGED_FILE_VALUES, ...overrides });

  const insertRun = (overrides: Record<string, unknown> = {}): Promise<string> =>
    insertRow('import_run', { ...IMPORT_RUN_VALUES, ...overrides });

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0006-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    // Dấu ? để lỗi gốc của beforeAll (pool hay database chưa dựng được) không bị che bởi lỗi ở đây.
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  // Schema dựng một lần ở beforeAll; mỗi test bắt đầu từ các bảng rỗng nên không phụ thuộc thứ tự.
  beforeEach(async () => {
    await query('TRUNCATE staged_file, import_run_item, import_run_error, import_run, account, hub CASCADE');
  });

  it('DM-31, DM-33: áp dụng tệp 0006_import_staged và tạo đủ bốn bảng', async () => {
    const applied = await query('SELECT version, name FROM schema_migration ORDER BY version');
    expect(applied.rows).toEqual([
      { version: '0001', name: 'hub_account' },
      { version: '0006', name: 'import_staged' },
    ]);
    const tables = await query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
          AND table_name IN ('import_run', 'import_run_error', 'import_run_item', 'staged_file') ORDER BY 1`,
    );
    expect(tables.rows).toEqual([
      { table_name: 'import_run' },
      { table_name: 'import_run_error' },
      { table_name: 'import_run_item' },
      { table_name: 'staged_file' },
    ]);
  });

  describe('bảng staged_file (DM-31)', () => {
    it('DM-31: đúng các cột của DM, không cột nào ngoài DM', async () => {
      const rows = await columns('staged_file');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['id', 'uuid', 'NO'],
        ['alias_id', 'uuid', 'NO'],
        ['original_name', 'text', 'NO'],
        ['size', 'int8', 'NO'],
        ['content_type', 'text', 'NO'],
        ['disk_path', 'text', 'NO'],
        ['bytes_received', 'int8', 'NO'],
        ['last_used_at', 'timestamptz', 'NO'],
        ['draft_id', 'text', 'NO'],
      ]);
    });

    it('DM-31: id tự sinh uuid là khóa chính và dòng đọc lại đúng các giá trị đã ghi', async () => {
      const alias = await insertAccount();
      const id = await insertStaged(alias);
      expect(id).toMatch(UUID);
      expect(await primaryKey('staged_file')).toEqual(['id']);
      const row = (await query('SELECT * FROM staged_file WHERE id = $1', [id])).rows[0];
      // bigint đọc về là chuỗi.
      expect(row).toMatchObject({ alias_id: alias, ...STAGED_FILE_VALUES, size: '1024' });
    });

    it('DM-31: last_used_at mặc định là giờ DB lúc ghi, bytes_received mặc định 0', async () => {
      const alias = await insertAccount();
      const id = await insertStaged(alias);
      expect((await column('staged_file', 'bytes_received')).column_default).toBe('0');
      // So với now() của chính DB, không dùng đồng hồ máy chạy test.
      const row = (
        await query(
          `SELECT bytes_received, last_used_at <= now() AND last_used_at > now() - interval '1 minute' AS used_now
             FROM staged_file WHERE id = $1`,
          [id],
        )
      ).rows[0];
      expect(row).toEqual({ bytes_received: '0', used_now: true });
    });

    it('DM-31: size và bytes_received là bigint, nhận giá trị lớn hơn 2^31 mà không bị cắt', async () => {
      const alias = await insertAccount();
      const id = await insertStaged(alias, { size: 5_000_000_000, bytes_received: 4_999_999_999 });
      const row = (await query('SELECT size, bytes_received FROM staged_file WHERE id = $1', [id])).rows[0];
      expect(row).toEqual({ size: '5000000000', bytes_received: '4999999999' });
    });

    it.each([['alias_id'], ['original_name'], ['size'], ['content_type'], ['disk_path'], ['draft_id']])(
      'DM-31: %s bắt buộc, NULL bị từ chối (23502)',
      async (name) => {
        const alias = await insertAccount();
        const failure = await failureOf(insertStaged(alias, { [name]: null }));
        expect(failure.code).toBe('23502');
      },
    );

    it('DM-31: alias_id là khóa ngoại tới account.id, alias không có thật bị từ chối (23503, staged_file_alias_id_fkey)', async () => {
      const failure = await failureOf(insertStaged(MISSING_UUID));
      expect(failure).toMatchObject({ code: '23503', constraint: 'staged_file_alias_id_fkey' });
    });

    it('DM-31: alias_id ON DELETE RESTRICT: xóa account còn tệp tạm bị từ chối (23503), hết tệp thì xóa được', async () => {
      const alias = await insertAccount();
      const file = await insertStaged(alias);
      const failure = await failureOf(query('DELETE FROM account WHERE id = $1', [alias]));
      expect(failure).toMatchObject({ code: '23503', constraint: 'staged_file_alias_id_fkey' });
      expect((await query('SELECT 1 FROM account WHERE id = $1', [alias])).rowCount).toBe(1);
      await query('DELETE FROM staged_file WHERE id = $1', [file]);
      await query('DELETE FROM account WHERE id = $1', [alias]);
      expect((await query('SELECT 1 FROM account WHERE id = $1', [alias])).rowCount).toBe(0);
    });

    it('DM-31: staged_file chỉ có đúng một khóa ngoại (alias_id → account.id RESTRICT), không khóa ngoại nào tới bản soạn', async () => {
      expect(await foreignKeys('staged_file')).toEqual([
        {
          name: 'staged_file_alias_id_fkey',
          target: 'account',
          local_column: 'alias_id',
          referenced_column: 'id',
          on_delete: 'r',
        },
      ]);
    });

    it('DM-31: draft_id không có khóa ngoại, giá trị không trỏ tới dòng nào vẫn ghi được và nhiều tệp cùng bản soạn', async () => {
      const alias = await insertAccount();
      await insertStaged(alias, { draft_id: 'ban-soan-khong-co-bang' });
      await insertStaged(alias, { draft_id: 'ban-soan-khong-co-bang', original_name: 'b.pdf' });
      const count = await query('SELECT count(*)::int AS n FROM staged_file WHERE draft_id = $1', ['ban-soan-khong-co-bang']);
      expect(count.rows).toEqual([{ n: 2 }]);
    });

    it('DM-31: hai tệp tạm cùng last_used_at đều ghi được (chỉ mục last_used_at không UNIQUE)', async () => {
      const alias = await insertAccount();
      await insertStaged(alias, { last_used_at: '2026-10-28T10:00:00Z' });
      await insertStaged(alias, { last_used_at: '2026-10-28T10:00:00Z', original_name: 'b.pdf' });
      expect((await query('SELECT count(*)::int AS n FROM staged_file')).rows).toEqual([{ n: 2 }]);
    });

    it('DM-31: có chỉ mục không UNIQUE trên alias_id (khóa ngoại RESTRICT, SUM của DM-32) và last_used_at (lượt dọn mỗi 1 phút)', async () => {
      expect(await secondaryIndexes('staged_file')).toEqual([
        { columns: ['alias_id'], unique: false },
        { columns: ['last_used_at'], unique: false },
      ]);
    });
  });

  describe('bảng import_run (DM-33)', () => {
    it('DM-33: đúng các cột của DM, không cột nào ngoài DM', async () => {
      const rows = await columns('import_run');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['id', 'uuid', 'NO'],
        ['kind', 'import_run_kind', 'NO'],
        ['source', 'text', 'NO'],
        ['target_alias_id', 'uuid', 'YES'],
        ['dry_run', 'bool', 'NO'],
        ['folder_counts', 'jsonb', 'NO'],
        ['skipped_count', 'int4', 'NO'],
        ['draft_count', 'int4', 'NO'],
        ['cutover_at', 'timestamptz', 'YES'],
        ['status', 'text', 'NO'],
      ]);
    });

    it('DM-33: id tự sinh uuid là khóa chính; mặc định số đếm rỗng, 0 bỏ qua, 0 draft, chưa cutover', async () => {
      const id = await insertRun();
      expect(id).toMatch(UUID);
      expect(await primaryKey('import_run')).toEqual(['id']);
      const row = (await query('SELECT * FROM import_run WHERE id = $1', [id])).rows[0];
      expect(row).toMatchObject({
        kind: 'import',
        source: 'nguon-hop-thu',
        target_alias_id: null,
        dry_run: false,
        folder_counts: {},
        skipped_count: 0,
        draft_count: 0,
        cutover_at: null,
        status: 'running',
      });
    });

    it('DM-33: kind là enum hai giá trị: nhập hoặc trở lại hộp thư thật', async () => {
      const labels = await query(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = 'import_run_kind' ORDER BY e.enumsortorder`,
      );
      expect(labels.rows.map((row: { enumlabel: string }) => row.enumlabel)).toEqual(['import', 'return_to_mailbox']);
      await insertRun({ kind: 'import' });
      await insertRun({ kind: 'return_to_mailbox' });
      const failure = await failureOf(insertRun({ kind: 'copy' }));
      expect(failure.code).toBe('22P02');
    });

    it.each([['kind'], ['source'], ['dry_run'], ['status']])(
      'DM-33: %s bắt buộc, NULL bị từ chối (23502)',
      async (name) => {
        const failure = await failureOf(insertRun({ [name]: null }));
        expect(failure.code).toBe('23502');
      },
    );

    it('DM-33: dry_run, kind, status không có giá trị mặc định (không đoán lượt chạy là chạy thử hay ở trạng thái nào)', async () => {
      for (const name of ['kind', 'source', 'dry_run', 'status']) {
        expect((await column('import_run', name)).column_default).toBeNull();
      }
    });

    it('DM-33: số đếm theo thư mục nguồn là jsonb, lưu và đọc lại đúng từng thư mục', async () => {
      const counts = { Inbox: 40, Sent: 30, Spam: 5, Trash: 3, Drafts: 2 };
      const id = await insertRun({ folder_counts: JSON.stringify(counts), skipped_count: 4, draft_count: 2 });
      const row = (await query('SELECT folder_counts, skipped_count, draft_count FROM import_run WHERE id = $1', [id])).rows[0];
      expect(row).toEqual({ folder_counts: counts, skipped_count: 4, draft_count: 2 });
    });

    it('DM-33: target_alias_id là uuid NULL, lượt chạy thử chưa có alias đích vẫn ghi được; alias không có thật bị từ chối (23503, import_run_target_alias_id_fkey)', async () => {
      await insertRun({ target_alias_id: null });
      const failure = await failureOf(insertRun({ target_alias_id: MISSING_UUID }));
      expect(failure).toMatchObject({ code: '23503', constraint: 'import_run_target_alias_id_fkey' });
    });

    it('DM-33: target_alias_id ON DELETE SET NULL: xóa account alias đích thì lượt chạy và trạng thái còn, alias đích về NULL', async () => {
      const alias = await insertAccount();
      const run = await insertRun({ target_alias_id: alias, status: 'copied', cutover_at: '2026-10-28T10:00:00Z' });
      await query('DELETE FROM account WHERE id = $1', [alias]);
      const row = (await query('SELECT target_alias_id, status, cutover_at IS NOT NULL AS cut FROM import_run WHERE id = $1', [run])).rows[0];
      expect(row).toEqual({ target_alias_id: null, status: 'copied', cut: true });
    });

    it('DM-33: import_run chỉ có đúng một khóa ngoại (target_alias_id → account.id SET NULL)', async () => {
      expect(await foreignKeys('import_run')).toEqual([
        {
          name: 'import_run_target_alias_id_fkey',
          target: 'account',
          local_column: 'target_alias_id',
          referenced_column: 'id',
          on_delete: 'n',
        },
      ]);
    });

    it('DM-33: hai lượt chạy cùng target_alias_id đều ghi được (chạy thử rồi chạy thật cùng alias, chỉ mục không UNIQUE)', async () => {
      const alias = await insertAccount();
      await insertRun({ target_alias_id: alias, dry_run: true });
      await insertRun({ target_alias_id: alias, dry_run: false });
      expect((await query('SELECT count(*)::int AS n FROM import_run WHERE target_alias_id = $1', [alias])).rows).toEqual([{ n: 2 }]);
    });

    it('DM-33: có chỉ mục không UNIQUE trên target_alias_id (khóa ngoại SET NULL và tra theo alias đích)', async () => {
      expect(await secondaryIndexes('import_run')).toEqual([{ columns: ['target_alias_id'], unique: false }]);
    });
  });

  describe('bảng import_run_error (DM-33)', () => {
    it('DM-33: đúng các cột của DM: run_id, id thư nguồn, mã lỗi; không cột nào ngoài DM', async () => {
      const rows = await columns('import_run_error');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['run_id', 'uuid', 'NO'],
        ['source_message_id', 'text', 'NO'],
        ['error_code', 'text', 'NO'],
      ]);
    });

    it.each([['run_id'], ['source_message_id'], ['error_code']])('DM-33: import_run_error.%s bắt buộc, NULL bị từ chối (23502)', async (name) => {
      const run = await insertRun();
      const values = { run_id: run, source_message_id: 'm-1', error_code: 'rate_limited', [name]: null };
      const failure = await failureOf(insertRow('import_run_error', values));
      expect(failure.code).toBe('23502');
    });

    it('DM-33: run_id là khóa ngoại tới import_run.id, lượt chạy không có thật bị từ chối (23503, import_run_error_run_id_fkey)', async () => {
      const failure = await failureOf(
        insertRow('import_run_error', { run_id: MISSING_UUID, source_message_id: 'm-1', error_code: 'x' }),
      );
      expect(failure).toMatchObject({ code: '23503', constraint: 'import_run_error_run_id_fkey' });
    });

    it('DM-33: run_id ON DELETE CASCADE: xóa lượt chạy xóa lỗi của nó và không đụng lỗi của lượt khác', async () => {
      const first = await insertRun();
      const second = await insertRun();
      await insertRow('import_run_error', { run_id: first, source_message_id: 'm-1', error_code: 'bad_mime' });
      await insertRow('import_run_error', { run_id: first, source_message_id: 'm-2', error_code: 'bad_mime' });
      await insertRow('import_run_error', { run_id: second, source_message_id: 'm-1', error_code: 'bad_mime' });
      await query('DELETE FROM import_run WHERE id = $1', [first]);
      const left = await query('SELECT run_id, source_message_id FROM import_run_error');
      expect(left.rows).toEqual([{ run_id: second, source_message_id: 'm-1' }]);
    });

    it('DM-33: import_run_error chỉ có đúng một khóa ngoại (run_id → import_run.id CASCADE) và có chỉ mục run_id không UNIQUE', async () => {
      expect(await foreignKeys('import_run_error')).toEqual([
        {
          name: 'import_run_error_run_id_fkey',
          target: 'import_run',
          local_column: 'run_id',
          referenced_column: 'id',
          on_delete: 'c',
        },
      ]);
      expect(await secondaryIndexes('import_run_error')).toEqual([{ columns: ['run_id'], unique: false }]);
    });

    it('DM-33: một lượt chạy ghi được nhiều lỗi, kể cả hai lỗi cho cùng một thư nguồn (DM không nêu khóa)', async () => {
      const run = await insertRun();
      await insertRow('import_run_error', { run_id: run, source_message_id: 'm-1', error_code: 'rate_limited' });
      await insertRow('import_run_error', { run_id: run, source_message_id: 'm-1', error_code: 'bad_mime' });
      expect((await query('SELECT count(*)::int AS n FROM import_run_error')).rows).toEqual([{ n: 2 }]);
    });
  });

  describe('bảng import_run_item (DM-33)', () => {
    it('DM-33: đúng các cột của DM: run_id, message_id; không cột nào ngoài DM', async () => {
      const rows = await columns('import_run_item');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['run_id', 'uuid', 'NO'],
        ['message_id', 'text', 'NO'],
      ]);
    });

    it.each([['run_id'], ['message_id']])('DM-33: import_run_item.%s bắt buộc, NULL bị từ chối (23502)', async (name) => {
      const run = await insertRun();
      const failure = await failureOf(insertRow('import_run_item', { run_id: run, message_id: '<m1@x>', [name]: null }));
      expect(failure.code).toBe('23502');
    });

    it('DM-33: run_id là khóa ngoại tới import_run.id, lượt chạy không có thật bị từ chối (23503, import_run_item_run_id_fkey)', async () => {
      const failure = await failureOf(insertRow('import_run_item', { run_id: MISSING_UUID, message_id: '<m1@x>' }));
      expect(failure).toMatchObject({ code: '23503', constraint: 'import_run_item_run_id_fkey' });
    });

    it('DM-33: run_id ON DELETE CASCADE: xóa lượt chạy xóa mục của nó và không đụng mục của lượt khác', async () => {
      const first = await insertRun();
      const second = await insertRun();
      await insertRow('import_run_item', { run_id: first, message_id: '<m1@x>' });
      await insertRow('import_run_item', { run_id: first, message_id: 'nguon-17' });
      await insertRow('import_run_item', { run_id: second, message_id: '<m1@x>' });
      await query('DELETE FROM import_run WHERE id = $1', [first]);
      const left = await query('SELECT run_id, message_id FROM import_run_item');
      expect(left.rows).toEqual([{ run_id: second, message_id: '<m1@x>' }]);
    });

    it('DM-33: import_run_item chỉ có đúng một khóa ngoại (run_id → import_run.id CASCADE) và có chỉ mục (run_id, message_id) không UNIQUE', async () => {
      expect(await foreignKeys('import_run_item')).toEqual([
        {
          name: 'import_run_item_run_id_fkey',
          target: 'import_run',
          local_column: 'run_id',
          referenced_column: 'id',
          on_delete: 'c',
        },
      ]);
      expect(await secondaryIndexes('import_run_item')).toEqual([{ columns: ['run_id', 'message_id'], unique: false }]);
    });

    it('DM-33: cùng message_id ghi hai lần trong một lượt chạy đều được (không UNIQUE có chủ đích, DM không nêu khóa)', async () => {
      const run = await insertRun();
      await insertRow('import_run_item', { run_id: run, message_id: '<m1@x>' });
      await insertRow('import_run_item', { run_id: run, message_id: '<m1@x>' });
      expect((await query('SELECT count(*)::int AS n FROM import_run_item')).rows).toEqual([{ n: 2 }]);
    });

    it('DM-33: xóa account alias đích không xóa lượt chạy nên mục và lỗi của lượt vẫn còn (chạy lại không trùng)', async () => {
      const alias = await insertAccount();
      const run = await insertRun({ target_alias_id: alias });
      await insertRow('import_run_item', { run_id: run, message_id: 'nguon-9' });
      await insertRow('import_run_error', { run_id: run, source_message_id: 'nguon-8', error_code: 'bad_mime' });
      await query('DELETE FROM account WHERE id = $1', [alias]);
      expect((await query('SELECT count(*)::int AS n FROM import_run_item')).rows).toEqual([{ n: 1 }]);
      expect((await query('SELECT count(*)::int AS n FROM import_run_error')).rows).toEqual([{ n: 1 }]);
    });
  });
});
