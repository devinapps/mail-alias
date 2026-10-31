import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 300_000;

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

const LEDGER_VALUES = {
  draft_id: 'draft-0001',
  rfc822_message_id: '<draft-0001@example.invalid>',
  state: 'sending',
};

// Chỉ áp dụng 0001 (hub, account) và 0040 (chép sang thư mục riêng) để test không phụ thuộc migration khác.
// Bảng bổ trợ mà DSN-1 chưa có DM (PLAN-4 Notes): DSN-1/RSK-02 (historyId cuối của hub), DSN-1/RZ-54 (sổ gửi theo bản soạn).
describe('migration 0040 bảng bổ trợ thư (DSN-1/RSK-02, DSN-1/RZ-54)', () => {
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
        `SELECT a.attname FROM pg_constraint c
           CROSS JOIN LATERAL unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
          WHERE c.contype = 'p' AND c.conrelid = $1::regclass ORDER BY k.ord`,
        [table],
      )
    ).rows.map((row: { attname: string }) => row.attname);

  // Chỉ mục ngoài khóa chính: cột theo đúng thứ tự và có UNIQUE hay không.
  const secondaryIndexes = async (table: string): Promise<Array<{ columns: string[]; unique: boolean }>> =>
    (
      await query(
        `SELECT array_agg(a.attname::text ORDER BY k.ord) AS columns, i.indisunique AS unique
           FROM pg_index i
           CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
          WHERE i.indrelid = $1::regclass AND NOT i.indisprimary
          GROUP BY i.indexrelid, i.indisunique ORDER BY 1`,
        [table],
      )
    ).rows as Array<{ columns: string[]; unique: boolean }>;

  const enumLabels = async (type: string): Promise<string[]> =>
    (
      await query(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
          WHERE t.typname = $1 ORDER BY e.enumsortorder`,
        [type],
      )
    ).rows.map((row: { enumlabel: string }) => row.enumlabel);

  const insertRow = async (table: string, fields: Record<string, unknown>): Promise<string> => {
    const names = Object.keys(fields);
    const result = await query(
      `INSERT INTO ${table} (${names.map((name) => `"${name}"`).join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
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

  const insertHub = (): Promise<string> =>
    insertRow('hub', { address: address(`h${Math.random().toString(36).slice(2)}`), state: 'enabled' });

  const insertCursor = (hub: string, overrides: Record<string, unknown> = {}): Promise<string> =>
    insertRow('mail_sync_cursor', { hub_id: hub, history_id: 123_456, ...overrides });

  const insertLedger = (alias: string, overrides: Record<string, unknown> = {}): Promise<string> =>
    insertRow('mail_send_ledger', { alias_id: alias, ...LEDGER_VALUES, ...overrides });

  const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0040-'));
    for (const file of ['0001_hub_account.sql', '0040_mail_support.sql']) {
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
    await query('TRUNCATE mail_sync_cursor, mail_send_ledger, account, hub CASCADE');
  });

  it('RSK-02, RZ-54: áp dụng tệp 0040_mail_support và tạo đủ hai bảng', async () => {
    const applied = await query('SELECT version, name FROM schema_migration ORDER BY version');
    expect(applied.rows).toEqual([
      { version: '0001', name: 'hub_account' },
      { version: '0040', name: 'mail_support' },
    ]);
    const tables = await query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
          AND table_name IN ('mail_sync_cursor', 'mail_send_ledger') ORDER BY 1`,
    );
    expect(tables.rows).toEqual([{ table_name: 'mail_send_ledger' }, { table_name: 'mail_sync_cursor' }]);
  });

  describe('bảng mail_sync_cursor (DSN-1/RSK-02)', () => {
    it('RSK-02: đúng các cột hub_id, history_id, watch_expires_at, updated_at', async () => {
      const rows = await columns('mail_sync_cursor');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['hub_id', 'uuid', 'NO'],
        ['history_id', 'int8', 'NO'],
        ['watch_expires_at', 'timestamptz', 'YES'],
        ['updated_at', 'timestamptz', 'NO'],
      ]);
    });

    it('RSK-02: khóa chính là hub_id, mỗi hub đúng một con trỏ (23505, mail_sync_cursor_pkey)', async () => {
      expect(await primaryKey('mail_sync_cursor')).toEqual(['hub_id']);
      const hub = await insertHub();
      await insertCursor(hub);
      const failure = await failureOf(insertCursor(hub, { history_id: 999 }));
      expect(failure).toMatchObject({ code: '23505', constraint: 'mail_sync_cursor_pkey' });
    });

    it('RSK-02: hub_id trỏ tới hub, ON DELETE RESTRICT', async () => {
      expect(await foreignKeys('mail_sync_cursor')).toEqual([
        {
          name: 'mail_sync_cursor_hub_id_fkey',
          target: 'hub',
          local_column: 'hub_id',
          referenced_column: 'id',
          on_delete: 'r',
        },
      ]);
    });

    it('RSK-02: hub_id không có trong hub bị từ chối (23503, mail_sync_cursor_hub_id_fkey)', async () => {
      const failure = await failureOf(insertCursor(MISSING_UUID));
      expect(failure).toMatchObject({ code: '23503', constraint: 'mail_sync_cursor_hub_id_fkey' });
    });

    it('RSK-02: xóa hub còn con trỏ bị từ chối (23503), hub và con trỏ còn nguyên; hub không có con trỏ xóa được', async () => {
      const hub = await insertHub();
      await insertCursor(hub);
      const failure = await failureOf(query('DELETE FROM hub WHERE id = $1', [hub]));
      expect(failure).toMatchObject({ code: '23503', constraint: 'mail_sync_cursor_hub_id_fkey' });
      expect((await query('SELECT count(*)::int AS n FROM hub WHERE id = $1', [hub])).rows).toEqual([{ n: 1 }]);
      expect((await query('SELECT count(*)::int AS n FROM mail_sync_cursor')).rows).toEqual([{ n: 1 }]);

      const bare = await insertHub();
      await query('DELETE FROM hub WHERE id = $1', [bare]);
      expect((await query('SELECT count(*)::int AS n FROM hub WHERE id = $1', [bare])).rows).toEqual([{ n: 0 }]);
    });

    it.each([['hub_id'], ['history_id'], ['updated_at']])('RSK-02: %s bắt buộc, NULL bị từ chối (23502)', async (name) => {
      const hub = await insertHub();
      expect((await failureOf(insertCursor(hub, { [name]: null }))).code).toBe('23502');
    });

    it('RSK-02: watch_expires_at được để NULL (hub chưa đăng ký watch), history_id lưu giá trị lớn nguyên vẹn', async () => {
      const hub = await insertHub();
      await insertCursor(hub, { history_id: '9007199254740993', watch_expires_at: null });
      expect((await query('SELECT history_id::text AS history_id, watch_expires_at FROM mail_sync_cursor')).rows).toEqual([
        { history_id: '9007199254740993', watch_expires_at: null },
      ]);
    });

    it('RSK-02: updated_at mặc định là giờ chèn dòng; giá trị ứng dụng đặt được giữ nguyên', async () => {
      expect((await column('mail_sync_cursor', 'updated_at')).column_default).toBe('now()');
      const [first, second] = [await insertHub(), await insertHub()];
      await insertCursor(first);
      await insertCursor(second, { updated_at: '2026-10-01T00:00:00Z' });
      const rows = (
        await query(
          `SELECT hub_id, updated_at = '2026-10-01T00:00:00Z'::timestamptz AS at_given,
                  now() - updated_at < interval '1 minute' AS recent FROM mail_sync_cursor`,
        )
      ).rows;
      expect(rows).toContainEqual({ hub_id: first, at_given: false, recent: true });
      expect(rows).toContainEqual({ hub_id: second, at_given: true, recent: false });
    });

    it('RSK-02: không chỉ mục nào ngoài khóa chính (khóa chính đã phục vụ tra theo hub_id)', async () => {
      expect(await secondaryIndexes('mail_sync_cursor')).toEqual([]);
    });
  });

  describe('bảng mail_send_ledger (DSN-1/RZ-54)', () => {
    it('RZ-54: đúng các cột draft_id, alias_id, rfc822_message_id, state, gmail_message_id, updated_at', async () => {
      const rows = await columns('mail_send_ledger');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['draft_id', 'text', 'NO'],
        ['alias_id', 'uuid', 'NO'],
        ['rfc822_message_id', 'text', 'NO'],
        ['state', 'mail_send_state', 'NO'],
        ['gmail_message_id', 'text', 'YES'],
        ['updated_at', 'timestamptz', 'NO'],
      ]);
    });

    it('RZ-54: khóa chính là (alias_id, draft_id), cùng alias cùng bản soạn chỉ một dòng (23505, mail_send_ledger_pkey)', async () => {
      expect(await primaryKey('mail_send_ledger')).toEqual(['alias_id', 'draft_id']);
      const alias = await insertAccount();
      await insertLedger(alias);
      const failure = await failureOf(insertLedger(alias, { rfc822_message_id: '<other@example.invalid>' }));
      expect(failure).toMatchObject({ code: '23505', constraint: 'mail_send_ledger_pkey' });
    });

    it('RZ-54: hai alias khác nhau cùng draft_id đều chèn được, dòng không đụng nhau', async () => {
      const [first, second] = [await insertAccount(), await insertAccount()];
      await insertLedger(first, { rfc822_message_id: '<first@example.invalid>' });
      await insertLedger(second, { rfc822_message_id: '<second@example.invalid>', state: 'sent', gmail_message_id: 'gmail-0002' });
      const rows = (
        await query('SELECT alias_id, draft_id, rfc822_message_id, state::text AS state, gmail_message_id FROM mail_send_ledger ORDER BY rfc822_message_id')
      ).rows;
      expect(rows).toEqual([
        { alias_id: first, draft_id: 'draft-0001', rfc822_message_id: '<first@example.invalid>', state: 'sending', gmail_message_id: null },
        { alias_id: second, draft_id: 'draft-0001', rfc822_message_id: '<second@example.invalid>', state: 'sent', gmail_message_id: 'gmail-0002' },
      ]);
      await query("UPDATE mail_send_ledger SET state = 'sent', gmail_message_id = 'gmail-0001' WHERE alias_id = $1 AND draft_id = 'draft-0001'", [first]);
      expect(
        (await query("SELECT gmail_message_id FROM mail_send_ledger WHERE alias_id = $1 AND draft_id = 'draft-0001'", [second])).rows,
      ).toEqual([{ gmail_message_id: 'gmail-0002' }]);
    });

    it('RZ-54: alias_id trỏ tới account, ON DELETE CASCADE', async () => {
      expect(await foreignKeys('mail_send_ledger')).toEqual([
        {
          name: 'mail_send_ledger_alias_id_fkey',
          target: 'account',
          local_column: 'alias_id',
          referenced_column: 'id',
          on_delete: 'c',
        },
      ]);
    });

    it('RZ-54: alias_id không có trong account bị từ chối (23503, mail_send_ledger_alias_id_fkey)', async () => {
      const failure = await failureOf(insertLedger(MISSING_UUID));
      expect(failure).toMatchObject({ code: '23503', constraint: 'mail_send_ledger_alias_id_fkey' });
    });

    it('RZ-54: xóa cứng tài khoản xóa các dòng sổ gửi của nó, dòng của tài khoản khác còn nguyên', async () => {
      const [gone, kept] = [await insertAccount(), await insertAccount()];
      await insertLedger(gone, { draft_id: 'draft-gone-1' });
      await insertLedger(gone, { draft_id: 'draft-gone-2' });
      await insertLedger(kept, { draft_id: 'draft-kept' });
      await query('DELETE FROM account WHERE id = $1', [gone]);
      expect((await query('SELECT draft_id, alias_id FROM mail_send_ledger')).rows).toEqual([
        { draft_id: 'draft-kept', alias_id: kept },
      ]);
    });

    it.each([['draft_id'], ['alias_id'], ['rfc822_message_id'], ['state'], ['updated_at']])(
      'RZ-54: %s bắt buộc, NULL bị từ chối (23502)',
      async (name) => {
        const alias = await insertAccount();
        expect((await failureOf(insertLedger(alias, { [name]: null }))).code).toBe('23502');
      },
    );

    it('RZ-54: state là enum đúng hai giá trị sending, sent', async () => {
      expect(await enumLabels('mail_send_state')).toEqual(['sending', 'sent']);
    });

    it.each([['failed'], ['Sent'], ['']])('RZ-54: state "%s" ngoài enum bị từ chối (22P02)', async (state) => {
      const alias = await insertAccount();
      expect((await failureOf(insertLedger(alias, { state }))).code).toBe('22P02');
    });

    it('RZ-54: state không có DEFAULT (ứng dụng đặt tường minh khi khóa dòng bản soạn)', async () => {
      expect((await column('mail_send_ledger', 'state')).column_default).toBeNull();
    });

    it('RZ-54: dòng sending chưa có gmail_message_id, chuyển sang sent kèm gmail_message_id đọc lại đúng', async () => {
      const alias = await insertAccount();
      await insertLedger(alias);
      await query("UPDATE mail_send_ledger SET state = 'sent', gmail_message_id = 'gmail-0001' WHERE draft_id = 'draft-0001'");
      expect(
        (await query('SELECT state::text AS state, gmail_message_id, rfc822_message_id FROM mail_send_ledger')).rows,
      ).toEqual([{ state: 'sent', gmail_message_id: 'gmail-0001', rfc822_message_id: '<draft-0001@example.invalid>' }]);
    });

    it('RZ-54: state = sent mà không có gmail_message_id bị từ chối (23514, mail_send_ledger_gmail_message_id_state_check)', async () => {
      const alias = await insertAccount();
      const failure = await failureOf(insertLedger(alias, { state: 'sent', gmail_message_id: null }));
      expect(failure).toMatchObject({ code: '23514', constraint: 'mail_send_ledger_gmail_message_id_state_check' });
    });

    it('RZ-54: state = sending mà đã có gmail_message_id bị từ chối (23514, mail_send_ledger_gmail_message_id_state_check)', async () => {
      const alias = await insertAccount();
      const failure = await failureOf(insertLedger(alias, { state: 'sending', gmail_message_id: 'gmail-0001' }));
      expect(failure).toMatchObject({ code: '23514', constraint: 'mail_send_ledger_gmail_message_id_state_check' });
    });

    it('RZ-54: updated_at mặc định là giờ chèn dòng', async () => {
      expect((await column('mail_send_ledger', 'updated_at')).column_default).toBe('now()');
      const alias = await insertAccount();
      await insertLedger(alias);
      expect(
        (await query("SELECT now() - updated_at < interval '1 minute' AS recent FROM mail_send_ledger")).rows,
      ).toEqual([{ recent: true }]);
    });

    it('RZ-54: không chỉ mục nào ngoài khóa chính; khóa chính (alias_id, draft_id) dẫn đầu bằng alias_id nên đã phục vụ khóa ngoại', async () => {
      expect(await secondaryIndexes('mail_send_ledger')).toEqual([]);
    });
  });
});
