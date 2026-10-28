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

interface IndexRow {
  columns: string[];
  unique: boolean;
}

const STATE_VALUES = {
  gmail_message_id: 'msg-0001',
  read: false,
  sent_by_alias: false,
  view: 'active',
  entered_view_at: '2026-10-01T00:00:00Z',
};

const INDEX_VALUES = {
  id: 'msg-0001',
  thread_id: 'thread-0001',
  internal_date: 1_790_000_000_000,
};

const RUN_VALUES = { kind: 'import', source: 'nguon-hop-thu', dry_run: false, status: 'running' };

// Chỉ áp dụng 0001 (hub, account), 0006 (import_run) và 0007 (chép sang thư mục riêng) để test không phụ thuộc migration khác.
describe('migration 0007 thư (DSN-1/DM-27, DM-28, DM-29, DM-30, DM-35)', () => {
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

  // Cột khóa chính theo đúng thứ tự khai báo trong khóa.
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

  // Chỉ mục ngoài khóa chính: cột theo đúng thứ tự (thêm hậu tố " DESC" khi giảm dần) và có UNIQUE hay không.
  const secondaryIndexes = async (table: string): Promise<IndexRow[]> =>
    (
      await query(
        `SELECT array_agg(a.attname::text || CASE WHEN (i.indoption[k.ord::int - 1] & 1) = 1 THEN ' DESC' ELSE '' END
                          ORDER BY k.ord) AS columns, i.indisunique AS unique
           FROM pg_index i
           CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum
          WHERE i.indrelid = $1::regclass AND NOT i.indisprimary
          GROUP BY i.indexrelid, i.indisunique ORDER BY 1`,
        [table],
      )
    ).rows as IndexRow[];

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

  const insertRun = (): Promise<string> => insertRow('import_run', RUN_VALUES);

  const insertState = (alias: string, overrides: Record<string, unknown> = {}): Promise<string> =>
    insertRow('alias_message_state', { alias_id: alias, ...STATE_VALUES, ...overrides });

  const insertIndex = (hub: string, overrides: Record<string, unknown> = {}): Promise<string> =>
    insertRow('message_index', { hub_id: hub, ...INDEX_VALUES, ...overrides });

  const insertOwnership = (alias: string, overrides: Record<string, unknown> = {}): Promise<string> =>
    insertRow('message_ownership', { alias_id: alias, gmail_message_id: 'msg-0001', source: 'same_hub_send', ...overrides });

  const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0007-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) {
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
    await query('TRUNCATE alias_message_state, message_index, message_ownership, import_run, account, hub CASCADE');
  });

  it('DM-27, DM-35: áp dụng tệp 0007_mail và tạo đủ ba bảng', async () => {
    const applied = await query('SELECT version, name FROM schema_migration ORDER BY version');
    expect(applied.rows).toEqual([
      { version: '0001', name: 'hub_account' },
      { version: '0006', name: 'import_staged' },
      { version: '0007', name: 'mail' },
    ]);
    const tables = await query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
          AND table_name IN ('alias_message_state', 'message_index', 'message_ownership') ORDER BY 1`,
    );
    expect(tables.rows).toEqual([
      { table_name: 'alias_message_state' },
      { table_name: 'message_index' },
      { table_name: 'message_ownership' },
    ]);
  });

  describe('bảng alias_message_state (DM-27, DM-28, DM-29, DM-30)', () => {
    it('DM-27: đúng các cột của DM, không cột nào ngoài DM (không cột nội dung thư)', async () => {
      const rows = await columns('alias_message_state');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['alias_id', 'uuid', 'NO'],
        ['gmail_message_id', 'text', 'NO'],
        ['read', 'bool', 'NO'],
        ['sent_by_alias', 'bool', 'NO'],
        ['view', 'message_view', 'NO'],
        ['view_before_trash', 'message_view_before_trash', 'YES'],
        ['entered_view_at', 'timestamptz', 'NO'],
      ]);
    });

    it('DM-27, DM-28, DM-30: read, sent_by_alias, view, entered_view_at không có DEFAULT (ứng dụng đặt tường minh)', async () => {
      for (const name of ['read', 'sent_by_alias', 'view', 'entered_view_at']) {
        expect((await column('alias_message_state', name)).column_default, name).toBeNull();
      }
    });

    it.each([['alias_id'], ['gmail_message_id'], ['read'], ['sent_by_alias'], ['view'], ['entered_view_at']])(
      'DM-27, DM-28, DM-30: %s bắt buộc, NULL bị từ chối (23502)',
      async (name) => {
        const alias = await insertAccount();
        expect((await failureOf(insertState(alias, { [name]: null }))).code).toBe('23502');
      },
    );

    it('DM-27: dòng đọc lại đúng các giá trị đã ghi, entered_view_at là giá trị ứng dụng đặt, không phải giờ chèn', async () => {
      const alias = await insertAccount();
      await insertState(alias, { read: true, sent_by_alias: true, view: 'spam' });
      const row = (
        await query(
          `SELECT alias_id, gmail_message_id, read, sent_by_alias, view::text AS view, view_before_trash,
                  entered_view_at = '2026-10-01T00:00:00Z'::timestamptz AS at_given FROM alias_message_state`,
        )
      ).rows[0];
      expect(row).toEqual({
        alias_id: alias,
        gmail_message_id: 'msg-0001',
        read: true,
        sent_by_alias: true,
        view: 'spam',
        view_before_trash: null,
        at_given: true,
      });
    });

    it('DM-28: view là enum đúng năm giá trị theo thứ tự của DM', async () => {
      expect(await enumLabels('message_view')).toEqual(['active', 'spam', 'trash', 'imported', 'purged']);
    });

    it.each([['active'], ['spam'], ['imported'], ['purged']])('DM-28: view %s nhận được khi view_before_trash NULL', async (view) => {
      const alias = await insertAccount();
      await insertState(alias, { view });
      expect((await query('SELECT view::text AS view FROM alias_message_state')).rows).toEqual([{ view }]);
    });

    it.each([['archived'], ['Active'], ['']])('DM-28: view "%s" ngoài enum bị từ chối (22P02)', async (view) => {
      const alias = await insertAccount();
      expect((await failureOf(insertState(alias, { view }))).code).toBe('22P02');
    });

    it('DM-28: sent_by_alias là cờ của riêng từng alias, cùng thư có thể khác nhau giữa hai alias', async () => {
      const [sender, receiver] = [await insertAccount(), await insertAccount()];
      await insertState(sender, { sent_by_alias: true, read: true });
      await insertState(receiver, { sent_by_alias: false, read: false });
      const rows = (await query('SELECT alias_id, sent_by_alias FROM alias_message_state ORDER BY sent_by_alias DESC')).rows;
      expect(rows).toEqual([
        { alias_id: sender, sent_by_alias: true },
        { alias_id: receiver, sent_by_alias: false },
      ]);
    });

    it('DM-29: view_before_trash là enum đúng hai giá trị active, spam', async () => {
      expect(await enumLabels('message_view_before_trash')).toEqual(['active', 'spam']);
    });

    it.each([['active'], ['spam']])('DM-29: view = trash với view_before_trash %s được nhận', async (before) => {
      const alias = await insertAccount();
      await insertState(alias, { view: 'trash', view_before_trash: before });
      expect((await query('SELECT view_before_trash::text AS before FROM alias_message_state')).rows).toEqual([{ before }]);
    });

    it('DM-29: view = trash mà view_before_trash NULL bị từ chối (23514, alias_message_state_view_before_trash_check)', async () => {
      const alias = await insertAccount();
      const failure = await failureOf(insertState(alias, { view: 'trash', view_before_trash: null }));
      expect(failure).toMatchObject({ code: '23514', constraint: 'alias_message_state_view_before_trash_check' });
    });

    it.each([['active'], ['spam'], ['imported'], ['purged']])(
      'DM-29: view = %s mà view_before_trash có giá trị bị từ chối (23514, alias_message_state_view_before_trash_check)',
      async (view) => {
        const alias = await insertAccount();
        const failure = await failureOf(insertState(alias, { view, view_before_trash: 'active' }));
        expect(failure).toMatchObject({ code: '23514', constraint: 'alias_message_state_view_before_trash_check' });
      },
    );

    it('DM-29: view_before_trash không nhận trash hay giá trị lạ (22P02)', async () => {
      const alias = await insertAccount();
      expect((await failureOf(insertState(alias, { view: 'trash', view_before_trash: 'trash' }))).code).toBe('22P02');
      expect((await failureOf(insertState(alias, { view: 'trash', view_before_trash: 'imported' }))).code).toBe('22P02');
    });

    it('DM-29: đổi view bằng UPDATE cũng phải giữ ràng buộc, vào trash phải kèm view_before_trash và rời trash phải xóa nó', async () => {
      const alias = await insertAccount();
      await insertState(alias);
      const key = [alias, 'msg-0001'];
      const intoTrashBare = await failureOf(
        query("UPDATE alias_message_state SET view = 'trash' WHERE alias_id = $1 AND gmail_message_id = $2", key),
      );
      expect(intoTrashBare).toMatchObject({ code: '23514', constraint: 'alias_message_state_view_before_trash_check' });
      await query(
        "UPDATE alias_message_state SET view = 'trash', view_before_trash = 'active' WHERE alias_id = $1 AND gmail_message_id = $2",
        key,
      );
      const leaveKeepingBefore = await failureOf(
        query("UPDATE alias_message_state SET view = 'purged' WHERE alias_id = $1 AND gmail_message_id = $2", key),
      );
      expect(leaveKeepingBefore).toMatchObject({ code: '23514', constraint: 'alias_message_state_view_before_trash_check' });
      await query(
        "UPDATE alias_message_state SET view = 'active', view_before_trash = NULL WHERE alias_id = $1 AND gmail_message_id = $2",
        key,
      );
      expect((await query('SELECT view::text AS view FROM alias_message_state')).rows).toEqual([{ view: 'active' }]);
    });

    it('DM-27: khóa chính là (alias_id, gmail_message_id) theo thứ tự đó, trùng bị từ chối (23505, alias_message_state_pkey)', async () => {
      expect(await primaryKey('alias_message_state')).toEqual(['alias_id', 'gmail_message_id']);
      const [first, second] = [await insertAccount(), await insertAccount()];
      await insertState(first);
      const failure = await failureOf(insertState(first, { view: 'spam' }));
      expect(failure).toMatchObject({ code: '23505', constraint: 'alias_message_state_pkey' });
      // Cùng thư với alias khác, hay alias cũ với thư khác, là dòng khác.
      await insertState(second);
      await insertState(first, { gmail_message_id: 'msg-0002' });
      expect((await query('SELECT count(*)::int AS n FROM alias_message_state')).rows).toEqual([{ n: 3 }]);
    });

    it('DM-27: alias_id là khóa ngoại tới account.id, alias không có thật bị từ chối (23503, alias_message_state_alias_id_fkey)', async () => {
      const failure = await failureOf(insertState(MISSING_UUID));
      expect(failure).toMatchObject({ code: '23503', constraint: 'alias_message_state_alias_id_fkey' });
    });

    it('DM-27: alias_id ON DELETE CASCADE: xóa account xóa trạng thái của nó, trạng thái alias khác còn nguyên', async () => {
      const [gone, kept] = [await insertAccount(), await insertAccount()];
      await insertState(gone);
      await insertState(kept);
      await query('DELETE FROM account WHERE id = $1', [gone]);
      expect((await query('SELECT alias_id FROM alias_message_state')).rows).toEqual([{ alias_id: kept }]);
    });

    it('DM-27: alias_message_state chỉ có đúng một khóa ngoại (alias_id → account.id CASCADE), không có khóa ngoại tới message_index', async () => {
      expect(await foreignKeys('alias_message_state')).toEqual([
        {
          name: 'alias_message_state_alias_id_fkey',
          target: 'account',
          local_column: 'alias_id',
          referenced_column: 'id',
          on_delete: 'c',
        },
      ]);
      const toIndex = await query(
        "SELECT count(*)::int AS n FROM pg_constraint WHERE contype = 'f' AND confrelid = 'message_index'::regclass",
      );
      expect(toIndex.rows).toEqual([{ n: 0 }]);
    });

    it('DM-27: dựng lại message_index (xóa hết) không xóa trạng thái đọc và view của alias', async () => {
      const [alias, hub] = [await insertAccount(), await insertHub()];
      await insertIndex(hub);
      await insertState(alias, { read: true, view: 'spam' });
      await query('DELETE FROM message_index');
      expect((await query('SELECT read, view::text AS view FROM alias_message_state')).rows).toEqual([
        { read: true, view: 'spam' },
      ]);
    });

    it('DM-27: chỉ có một chỉ mục ngoài khóa chính, (alias_id, view) không UNIQUE', async () => {
      expect(await secondaryIndexes('alias_message_state')).toEqual([{ columns: ['alias_id', 'view'], unique: false }]);
    });
  });

  describe('bảng message_index (DM-35, IC-04, DEC-18)', () => {
    it('DM-35: đúng các cột của DM, không có tiêu đề, snippet, tên hiển thị người gửi hay nội dung', async () => {
      const rows = await columns('message_index');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['hub_id', 'uuid', 'NO'],
        ['id', 'text', 'NO'],
        ['thread_id', 'text', 'NO'],
        ['internal_date', 'int8', 'NO'],
        ['to_addresses', '_text', 'NO'],
        ['cc_addresses', '_text', 'NO'],
        ['delivered_to', '_text', 'NO'],
        ['from_address', 'text', 'YES'],
        ['labels', '_text', 'NO'],
      ]);
      const names = rows.map((row) => row.column_name);
      expect(names.filter((name) => /subject|snippet|display|body|content|name/i.test(name))).toEqual([]);
    });

    it('DM-35: to_addresses, cc_addresses, delivered_to và labels đều mặc định mảng rỗng (theo ý DSN-1 0.1.2: ba danh sách địa chỉ NOT NULL DEFAULT)', async () => {
      for (const name of ['to_addresses', 'cc_addresses', 'delivered_to', 'labels']) {
        expect((await column('message_index', name)).column_default, name).toBe("'{}'::text[]");
      }
      const hub = await insertHub();
      await insertIndex(hub);
      const row = (await query('SELECT delivered_to, labels, to_addresses, cc_addresses, from_address FROM message_index')).rows[0];
      expect(row).toEqual({ delivered_to: [], labels: [], to_addresses: [], cc_addresses: [], from_address: null });
    });

    it.each([['hub_id'], ['id'], ['thread_id'], ['internal_date'], ['to_addresses'], ['cc_addresses'], ['delivered_to'], ['labels']])(
      'DM-35: %s bắt buộc, NULL bị từ chối (23502)',
      async (name) => {
        const hub = await insertHub();
        expect((await failureOf(insertIndex(hub, { [name]: null }))).code).toBe('23502');
      },
    );

    it('DM-35: internal_date là bigint mili giây, nhận giá trị vượt 2^31 mà không bị cắt; các danh sách đọc lại đúng', async () => {
      const hub = await insertHub();
      await insertIndex(hub, {
        to_addresses: [address('to1'), address('to2')],
        cc_addresses: [address('cc1')],
        delivered_to: [address('alias1')],
        from_address: address('sender'),
        labels: ['INBOX', 'UNREAD'],
      });
      const row = (await query('SELECT * FROM message_index')).rows[0];
      expect(row).toMatchObject({
        hub_id: hub,
        id: 'msg-0001',
        thread_id: 'thread-0001',
        internal_date: '1790000000000',
        to_addresses: [address('to1'), address('to2')],
        cc_addresses: [address('cc1')],
        delivered_to: [address('alias1')],
        from_address: address('sender'),
        labels: ['INBOX', 'UNREAD'],
      });
    });

    it('DM-35: from_address NULL được nhận, địa chỉ đã chuẩn hóa (chữ thường, không dấu cách thừa) được nhận', async () => {
      const hub = await insertHub();
      await insertIndex(hub, { id: 'm1', from_address: null });
      await insertIndex(hub, { id: 'm2', from_address: address('nguoi.gui') });
      expect((await query('SELECT count(*)::int AS n FROM message_index')).rows).toEqual([{ n: 2 }]);
    });

    it.each([
      ['chữ hoa', address('Nguoi.Gui')],
      ['dấu cách đầu', ` ${address('nguoi.gui')}`],
      ['dấu cách cuối', `${address('nguoi.gui')} `],
    ])('DM-35: from_address có %s bị từ chối (23514, message_index_from_address_normalized_check)', async (_label, value) => {
      const hub = await insertHub();
      const failure = await failureOf(insertIndex(hub, { from_address: value }));
      expect(failure).toMatchObject({ code: '23514', constraint: 'message_index_from_address_normalized_check' });
    });

    // Ranh giới đã biết, chuẩn hóa thật ở CMP-07 theo RZ-46: btrim của Postgres chỉ cắt dấu cách nên CHECK không chặn
    // chuỗi rỗng và khoảng trắng khác dấu cách (tab); CHECK chỉ là lớp chặn cuối cho chữ hoa và dấu cách.
    it.each([
      ['chuỗi rỗng', ''],
      ['tab cuối', `${address('nguoi.gui')}\t`],
    ])('DM-35: from_address có %s qua CHECK (ranh giới đã biết, chuẩn hóa thật ở CMP-07 theo RZ-46)', async (_label, value) => {
      const hub = await insertHub();
      await insertIndex(hub, { from_address: value });
      expect((await query('SELECT from_address FROM message_index')).rows).toEqual([{ from_address: value }]);
    });

    it('DM-35: khóa chính là (hub_id, id) theo thứ tự đó, trùng bị từ chối (23505, message_index_pkey), cùng id ở hub khác là dòng khác', async () => {
      expect(await primaryKey('message_index')).toEqual(['hub_id', 'id']);
      const [hubA, hubB] = [await insertHub(), await insertHub()];
      await insertIndex(hubA);
      const failure = await failureOf(insertIndex(hubA, { thread_id: 'thread-khac' }));
      expect(failure).toMatchObject({ code: '23505', constraint: 'message_index_pkey' });
      await insertIndex(hubB);
      await insertIndex(hubA, { id: 'msg-0002' });
      expect((await query('SELECT count(*)::int AS n FROM message_index')).rows).toEqual([{ n: 3 }]);
    });

    it('DM-35: hub_id là khóa ngoại tới hub.id, hub không có thật bị từ chối (23503, message_index_hub_id_fkey)', async () => {
      const failure = await failureOf(insertIndex(MISSING_UUID));
      expect(failure).toMatchObject({ code: '23503', constraint: 'message_index_hub_id_fkey' });
    });

    it('DM-35: hub_id ON DELETE RESTRICT: xóa hub còn chỉ mục bị từ chối (23503), hết chỉ mục thì xóa được', async () => {
      const hub = await insertHub();
      await insertIndex(hub);
      const failure = await failureOf(query('DELETE FROM hub WHERE id = $1', [hub]));
      expect(failure).toMatchObject({ code: '23503', constraint: 'message_index_hub_id_fkey' });
      expect((await query('SELECT 1 FROM hub WHERE id = $1', [hub])).rowCount).toBe(1);
      await query('DELETE FROM message_index WHERE hub_id = $1', [hub]);
      await query('DELETE FROM hub WHERE id = $1', [hub]);
      expect((await query('SELECT 1 FROM hub WHERE id = $1', [hub])).rowCount).toBe(0);
    });

    it('DM-35: message_index chỉ có đúng một khóa ngoại (hub_id → hub.id RESTRICT)', async () => {
      expect(await foreignKeys('message_index')).toEqual([
        {
          name: 'message_index_hub_id_fkey',
          target: 'hub',
          local_column: 'hub_id',
          referenced_column: 'id',
          on_delete: 'r',
        },
      ]);
    });

    it('DM-35: chỉ có một chỉ mục ngoài khóa chính, (hub_id, internal_date DESC, thread_id) không UNIQUE', async () => {
      expect(await secondaryIndexes('message_index')).toEqual([
        { columns: ['hub_id', 'internal_date DESC', 'thread_id'], unique: false },
      ]);
    });
  });

  describe('bảng message_ownership (DM-35)', () => {
    it('DM-35: đúng các cột của DM, không cột nào ngoài DM', async () => {
      const rows = await columns('message_ownership');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['alias_id', 'uuid', 'NO'],
        ['gmail_message_id', 'text', 'NO'],
        ['source', 'message_ownership_source', 'NO'],
        ['import_run_id', 'uuid', 'YES'],
      ]);
    });

    it('DM-35: source là enum đúng hai giá trị same_hub_send, import_run theo thứ tự của DM', async () => {
      expect(await enumLabels('message_ownership_source')).toEqual(['same_hub_send', 'import_run']);
    });

    it.each([['alias_id'], ['gmail_message_id'], ['source']])('DM-35: %s bắt buộc, NULL bị từ chối (23502)', async (name) => {
      const alias = await insertAccount();
      expect((await failureOf(insertOwnership(alias, { [name]: null }))).code).toBe('23502');
    });

    it('DM-35: source ngoài enum bị từ chối (22P02)', async () => {
      const alias = await insertAccount();
      expect((await failureOf(insertOwnership(alias, { source: 'manual' }))).code).toBe('22P02');
    });

    it('DM-35: source = same_hub_send với import_run_id NULL được nhận', async () => {
      const alias = await insertAccount();
      await insertOwnership(alias, { source: 'same_hub_send', import_run_id: null });
      expect((await query('SELECT source::text AS source, import_run_id FROM message_ownership')).rows).toEqual([
        { source: 'same_hub_send', import_run_id: null },
      ]);
    });

    it('DM-35: source = same_hub_send mà có import_run_id bị từ chối (23514, message_ownership_import_run_id_source_check)', async () => {
      const [alias, run] = [await insertAccount(), await insertRun()];
      const failure = await failureOf(insertOwnership(alias, { source: 'same_hub_send', import_run_id: run }));
      expect(failure).toMatchObject({ code: '23514', constraint: 'message_ownership_import_run_id_source_check' });
    });

    it('DM-35: source = import_run với import_run_id có giá trị được nhận', async () => {
      const [alias, run] = [await insertAccount(), await insertRun()];
      await insertOwnership(alias, { source: 'import_run', import_run_id: run });
      expect((await query('SELECT source::text AS source, import_run_id FROM message_ownership')).rows).toEqual([
        { source: 'import_run', import_run_id: run },
      ]);
    });

    it('DM-35: source = import_run mà import_run_id NULL bị từ chối (23514, message_ownership_import_run_id_source_check)', async () => {
      const alias = await insertAccount();
      const failure = await failureOf(insertOwnership(alias, { source: 'import_run', import_run_id: null }));
      expect(failure).toMatchObject({ code: '23514', constraint: 'message_ownership_import_run_id_source_check' });
    });

    it('DM-35: khóa chính là (alias_id, gmail_message_id, source) theo thứ tự đó, trùng bị từ chối (23505, message_ownership_pkey)', async () => {
      expect(await primaryKey('message_ownership')).toEqual(['alias_id', 'gmail_message_id', 'source']);
      const alias = await insertAccount();
      await insertOwnership(alias);
      const failure = await failureOf(insertOwnership(alias));
      expect(failure).toMatchObject({ code: '23505', constraint: 'message_ownership_pkey' });
    });

    it('DM-35: cùng một thư có thể có đồng thời nguồn same_hub_send và nguồn import_run', async () => {
      const [alias, run] = [await insertAccount(), await insertRun()];
      await insertOwnership(alias, { source: 'same_hub_send' });
      await insertOwnership(alias, { source: 'import_run', import_run_id: run });
      const rows = (await query('SELECT source::text AS source FROM message_ownership ORDER BY message_ownership.source')).rows;
      expect(rows).toEqual([{ source: 'same_hub_send' }, { source: 'import_run' }]);
    });

    it('DM-35: ghi bằng ON CONFLICT DO NOTHING nên chạy lại nhập không lỗi và không thêm dòng', async () => {
      const [alias, run] = [await insertAccount(), await insertRun()];
      const insert = (): Promise<unknown> =>
        query(
          `INSERT INTO message_ownership (alias_id, gmail_message_id, source, import_run_id)
           VALUES ($1, 'msg-0001', 'import_run', $2) ON CONFLICT DO NOTHING`,
          [alias, run],
        );
      await insert();
      await insert();
      expect((await query('SELECT count(*)::int AS n FROM message_ownership')).rows).toEqual([{ n: 1 }]);
    });

    it('DM-35: alias_id là khóa ngoại tới account.id, alias không có thật bị từ chối (23503, message_ownership_alias_id_fkey)', async () => {
      const failure = await failureOf(insertOwnership(MISSING_UUID));
      expect(failure).toMatchObject({ code: '23503', constraint: 'message_ownership_alias_id_fkey' });
    });

    it('DM-35: alias_id ON DELETE CASCADE: xóa account xóa quyền sở hữu của nó, của alias khác còn nguyên', async () => {
      const [gone, kept] = [await insertAccount(), await insertAccount()];
      await insertOwnership(gone);
      await insertOwnership(kept);
      await query('DELETE FROM account WHERE id = $1', [gone]);
      expect((await query('SELECT alias_id FROM message_ownership')).rows).toEqual([{ alias_id: kept }]);
    });

    it('DM-35: import_run_id là khóa ngoại tới import_run.id, lượt chạy không có thật bị từ chối (23503, message_ownership_import_run_id_fkey)', async () => {
      const alias = await insertAccount();
      const failure = await failureOf(insertOwnership(alias, { source: 'import_run', import_run_id: MISSING_UUID }));
      expect(failure).toMatchObject({ code: '23503', constraint: 'message_ownership_import_run_id_fkey' });
    });

    it('DM-35: import_run_id ON DELETE RESTRICT: xóa lượt chạy còn được tham chiếu bị từ chối (23503), hết tham chiếu thì xóa được', async () => {
      const [alias, run] = [await insertAccount(), await insertRun()];
      await insertOwnership(alias, { source: 'import_run', import_run_id: run });
      const failure = await failureOf(query('DELETE FROM import_run WHERE id = $1', [run]));
      expect(failure).toMatchObject({ code: '23503', constraint: 'message_ownership_import_run_id_fkey' });
      expect((await query('SELECT 1 FROM import_run WHERE id = $1', [run])).rowCount).toBe(1);
      await query('DELETE FROM message_ownership WHERE alias_id = $1', [alias]);
      await query('DELETE FROM import_run WHERE id = $1', [run]);
      expect((await query('SELECT 1 FROM import_run WHERE id = $1', [run])).rowCount).toBe(0);
    });

    it('DM-35: message_ownership có đúng hai khóa ngoại (alias_id → account.id CASCADE, import_run_id → import_run.id RESTRICT)', async () => {
      expect(await foreignKeys('message_ownership')).toEqual([
        {
          name: 'message_ownership_alias_id_fkey',
          target: 'account',
          local_column: 'alias_id',
          referenced_column: 'id',
          on_delete: 'c',
        },
        {
          name: 'message_ownership_import_run_id_fkey',
          target: 'import_run',
          local_column: 'import_run_id',
          referenced_column: 'id',
          on_delete: 'r',
        },
      ]);
    });

    it('DM-35: chỉ có một chỉ mục ngoài khóa chính, import_run_id không UNIQUE', async () => {
      expect(await secondaryIndexes('message_ownership')).toEqual([{ columns: ['import_run_id'], unique: false }]);
    });
  });
});
