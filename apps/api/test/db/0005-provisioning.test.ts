import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
// 0001 cần cho khóa ngoại sang hub và account; 0005 là tệp đang thử.
const MIGRATION_FILES = ['0001_hub_account.sql', '0005_provisioning.sql'];
const MISSING_ID = '00000000-0000-4000-8000-000000000000';

// Dựng địa chỉ lúc chạy, không viết literal địa chỉ (SPEC-4/AC-95).
const address = (local: string): string => `${local}@example.invalid`;

interface PgFailure {
  code: string;
  constraint?: string;
}

interface ColumnInfo {
  data_type: string;
  udt_name: string;
  is_nullable: string;
  column_default: string | null;
}

interface IndexInfo {
  name: string;
  unique: boolean;
  primary: boolean;
  columns: string[];
}

interface ForeignKeyInfo {
  conname: string;
  confdeltype: string;
  target: string;
  columns: string[];
}

describe('migration 0005 miền cấp phát (DSN-1/DM-18..DM-22)', () => {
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
  const count = async (sql: string, params: unknown[] = []): Promise<number> =>
    (await query(sql, params)).rowCount ?? 0;

  const insertRow = async (table: string, row: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const names = Object.keys(row);
    const result = await query(
      `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
      Object.values(row),
    );
    return result.rows[0] as Record<string, unknown>;
  };

  const insertHub = async (): Promise<string> =>
    (
      (await insertRow('hub', {
        address: address(`hub${Math.random().toString(36).slice(2)}`),
        state: 'enabled',
      })) as { id: string }
    ).id;

  const insertAccount = async (fields: Record<string, unknown> = {}): Promise<string> =>
    (
      (await insertRow('account', {
        address: address(`a${Math.random().toString(36).slice(2)}`),
        display_name: 'Ten Hien Thi',
        role: 'alias',
        state: 'enabled',
        password_hash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
        password_version: 1,
        ...fields,
      })) as { id: string }
    ).id;

  const insertReservation = (fields: Record<string, unknown>) => insertRow('slot_reservation', fields);
  const insertStep = (fields: Record<string, unknown>) => insertRow('provisioning_step', fields);
  const insertLeftover = (fields: Record<string, unknown>) =>
    insertRow('cleanup_leftover', { resource: 'group', detail: address('nhom'), ...fields });
  const insertAnnouncement = async (fields: Record<string, unknown> = {}): Promise<string> =>
    (
      (await insertRow('announcement', {
        subject: 'Tieu de',
        body: 'Noi dung',
        recipient_count: 3,
        ...fields,
      })) as { id: string }
    ).id;
  const insertFailure = (fields: Record<string, unknown>) =>
    insertRow('announcement_failure', { error_text: 'loi gui', ...fields });
  const insertRun = async (fields: Record<string, unknown> = {}): Promise<string> =>
    ((await insertRow('reconciliation_run', { trigger: 'manual', ...fields })) as { id: string }).id;
  const insertItem = (fields: Record<string, unknown>) =>
    insertRow('reconciliation_item', { kind: 'google_only', address: address('lech'), ...fields });

  const enumLabels = async (typeName: string): Promise<string[]> =>
    (
      await query(
        `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
         WHERE t.typname = $1 ORDER BY e.enumsortorder`,
        [typeName],
      )
    ).rows.map((row: { enumlabel: string }) => row.enumlabel);

  const columnOf = async (table: string, column: string): Promise<ColumnInfo | undefined> =>
    (
      await query(
        `SELECT data_type, udt_name, is_nullable, column_default FROM information_schema.columns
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

  // Cột của chỉ mục theo đúng thứ tự khai báo (bài học TK-16/TK-20: kiểm thứ tự cột và indisunique).
  const indexesOf = async (table: string): Promise<IndexInfo[]> =>
    (
      await query(
        `SELECT c.relname AS name, i.indisunique AS unique, i.indisprimary AS "primary",
                ARRAY(SELECT a.attname::text FROM unnest(i.indkey::int2[]) WITH ORDINALITY AS k(attnum, ord)
                      JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum ORDER BY k.ord) AS columns
         FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
         WHERE i.indrelid = $1::regclass ORDER BY c.relname`,
        [table],
      )
    ).rows as IndexInfo[];

  const foreignKeysOf = async (table: string): Promise<ForeignKeyInfo[]> =>
    (
      await query(
        `SELECT c.conname, c.confdeltype, c.confrelid::regclass::text AS target,
                ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
                      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.ord) AS columns
         FROM pg_constraint c WHERE c.conrelid = $1::regclass AND c.contype = 'f' ORDER BY c.conname`,
        [table],
      )
    ).rows as ForeignKeyInfo[];

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0005-'));
    for (const file of MIGRATION_FILES) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    expect(await runMigrations(pool, { dir })).toEqual(['0001_hub_account', '0005_provisioning']);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await query('TRUNCATE account, hub CASCADE');
  });

  it('DM-18..DM-22: tạo đúng bảy bảng với đúng các cột của DM, không thêm cột ngoài DM', async () => {
    expect(await columnNames('slot_reservation')).toEqual(['account_id', 'created_at', 'hub_id', 'kind']);
    expect(await columnNames('provisioning_step')).toEqual(
      ['account_id', 'error_text', 'finished_at', 'first_call_at', 'status', 'step'].sort(),
    );
    expect(await columnNames('cleanup_leftover')).toEqual(
      ['account_id', 'detail', 'id', 'last_error', 'resource', 'updated_at'].sort(),
    );
    expect(await columnNames('announcement')).toEqual(
      ['admin_id', 'body', 'created_at', 'id', 'recipient_count', 'sent_count', 'subject'].sort(),
    );
    expect(await columnNames('announcement_failure')).toEqual(['account_id', 'announcement_id', 'error_text']);
    expect(await columnNames('reconciliation_run')).toEqual(['id', 'started_at', 'trigger']);
    expect(await columnNames('reconciliation_item')).toEqual(
      [
        'acknowledged_at',
        'acknowledged_by',
        'address',
        'app_value',
        'google_value',
        'hub_id',
        'id',
        'kind',
        'run_id',
      ].sort(),
    );
  });

  describe('DM-18 slot_reservation', () => {
    it('DM-18: enum slot_reservation_kind gồm create, move_target, move_source, convert, migrate', async () => {
      expect(await enumLabels('slot_reservation_kind')).toEqual([
        'create',
        'move_target',
        'move_source',
        'convert',
        'migrate',
      ]);
      expect(await columnOf('slot_reservation', 'kind')).toMatchObject({
        udt_name: 'slot_reservation_kind',
        is_nullable: 'NO',
      });
    });

    it('DM-18: hub_id và account_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now()', async () => {
      expect(await columnOf('slot_reservation', 'hub_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect(await columnOf('slot_reservation', 'account_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect(await columnOf('slot_reservation', 'created_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      });
    });

    it('DM-18: khóa chính (account_id, kind) theo đúng thứ tự cột', async () => {
      const primary = (await indexesOf('slot_reservation')).filter((index) => index.primary);

      expect(primary).toEqual([
        { name: 'slot_reservation_pkey', unique: true, primary: true, columns: ['account_id', 'kind'] },
      ]);
    });

    it('DM-18: cùng account và cùng kind lần hai bị từ chối 23505 ở slot_reservation_pkey', async () => {
      const hubId = await insertHub();
      const accountId = await insertAccount();
      await insertReservation({ hub_id: hubId, account_id: accountId, kind: 'create' });

      const failure = await failureOf(insertReservation({ hub_id: hubId, account_id: accountId, kind: 'create' }));

      expect(failure).toMatchObject({ code: '23505', constraint: 'slot_reservation_pkey' });
    });

    it('DM-18: cùng account khác kind ghi được, và hai account cùng kind ghi được', async () => {
      const hubId = await insertHub();
      const first = await insertAccount();
      const second = await insertAccount();

      await insertReservation({ hub_id: hubId, account_id: first, kind: 'move_source' });
      await insertReservation({ hub_id: hubId, account_id: first, kind: 'move_target' });
      await insertReservation({ hub_id: hubId, account_id: second, kind: 'move_source' });

      expect(await count('SELECT 1 FROM slot_reservation')).toBe(3);
    });

    it('DM-18: kind ngoài enum bị từ chối 22P02, thiếu hub_id bị từ chối 23502', async () => {
      const hubId = await insertHub();
      const accountId = await insertAccount();

      expect(
        await failureOf(insertReservation({ hub_id: hubId, account_id: accountId, kind: 'delete' })),
      ).toMatchObject({ code: '22P02' });
      expect(
        await failureOf(insertReservation({ hub_id: null, account_id: accountId, kind: 'create' })),
      ).toMatchObject({ code: '23502' });
    });

    it('DM-18: created_at mặc định là lúc ghi (so với now() của DB, trong một phút)', async () => {
      const hubId = await insertHub();
      const accountId = await insertAccount();
      await insertReservation({ hub_id: hubId, account_id: accountId, kind: 'create' });

      const row = await query(`SELECT created_at BETWEEN now() - interval '1 minute' AND now() AS same FROM slot_reservation WHERE account_id = $1`, [
        accountId,
      ]);

      expect(row.rows[0]).toEqual({ same: true });
    });

    it('DM-18: khóa ngoại hub_id ON DELETE RESTRICT và account_id ON DELETE CASCADE', async () => {
      expect(await foreignKeysOf('slot_reservation')).toEqual([
        { conname: 'slot_reservation_account_id_fkey', confdeltype: 'c', target: 'account', columns: ['account_id'] },
        { conname: 'slot_reservation_hub_id_fkey', confdeltype: 'r', target: 'hub', columns: ['hub_id'] },
      ]);
    });

    it('DM-18: hub_id hoặc account_id không có trong bảng cha bị từ chối 23503', async () => {
      const hubId = await insertHub();
      const accountId = await insertAccount();

      expect(
        await failureOf(insertReservation({ hub_id: MISSING_ID, account_id: accountId, kind: 'create' })),
      ).toMatchObject({ code: '23503', constraint: 'slot_reservation_hub_id_fkey' });
      expect(
        await failureOf(insertReservation({ hub_id: hubId, account_id: MISSING_ID, kind: 'create' })),
      ).toMatchObject({ code: '23503', constraint: 'slot_reservation_account_id_fkey' });
    });

    it('DM-18: xóa hub còn chỗ giữ bị từ chối 23503, hub và chỗ giữ còn nguyên', async () => {
      const hubId = await insertHub();
      const accountId = await insertAccount();
      await insertReservation({ hub_id: hubId, account_id: accountId, kind: 'create' });

      const failure = await failureOf(query('DELETE FROM hub WHERE id = $1', [hubId]));

      expect(failure).toMatchObject({ code: '23503', constraint: 'slot_reservation_hub_id_fkey' });
      expect(await count('SELECT 1 FROM hub WHERE id = $1', [hubId])).toBe(1);
      expect(await count('SELECT 1 FROM slot_reservation WHERE account_id = $1', [accountId])).toBe(1);
    });

    it('DM-18: xóa account kéo theo mọi chỗ giữ của account đó, chỗ giữ của account khác còn nguyên', async () => {
      const hubId = await insertHub();
      const gone = await insertAccount();
      const kept = await insertAccount();
      await insertReservation({ hub_id: hubId, account_id: gone, kind: 'move_source' });
      await insertReservation({ hub_id: hubId, account_id: gone, kind: 'move_target' });
      await insertReservation({ hub_id: hubId, account_id: kept, kind: 'create' });

      await query('DELETE FROM account WHERE id = $1', [gone]);

      expect(await count('SELECT 1 FROM slot_reservation WHERE account_id = $1', [gone])).toBe(0);
      expect(await count('SELECT 1 FROM slot_reservation WHERE account_id = $1', [kept])).toBe(1);
    });

    it('DM-18: chỉ mục hub_id (không unique) cho phép đếm chỗ giữ theo hub và phục vụ khóa ngoại RESTRICT', async () => {
      const byHub = (await indexesOf('slot_reservation')).filter((index) => !index.primary);

      expect(byHub).toEqual([
        { name: 'slot_reservation_hub_id_idx', unique: false, primary: false, columns: ['hub_id'] },
      ]);
    });
  });

  describe('DM-19 provisioning_step', () => {
    it('DM-19: enum provisioning_step_name gồm group, send_as, calendar, drive_folder, probe_inbound, probe_outbound', async () => {
      expect(await enumLabels('provisioning_step_name')).toEqual([
        'group',
        'send_as',
        'calendar',
        'drive_folder',
        'probe_inbound',
        'probe_outbound',
      ]);
      expect(await columnOf('provisioning_step', 'step')).toMatchObject({
        udt_name: 'provisioning_step_name',
        is_nullable: 'NO',
      });
    });

    it('DM-19: enum provisioning_step_status gồm pending, done, failed; status NOT NULL', async () => {
      expect(await enumLabels('provisioning_step_status')).toEqual(['pending', 'done', 'failed']);
      expect(await columnOf('provisioning_step', 'status')).toMatchObject({
        udt_name: 'provisioning_step_status',
        is_nullable: 'NO',
      });
    });

    it('DM-19: first_call_at và finished_at timestamptz NULL, error_text text NULL, không có mặc định', async () => {
      for (const name of ['first_call_at', 'finished_at']) {
        expect(await columnOf('provisioning_step', name)).toMatchObject({
          data_type: 'timestamp with time zone',
          is_nullable: 'YES',
          column_default: null,
        });
      }
      expect(await columnOf('provisioning_step', 'error_text')).toMatchObject({
        data_type: 'text',
        is_nullable: 'YES',
        column_default: null,
      });
    });

    it('DM-19: một dòng mỗi bước: khóa chính (account_id, step), cùng bước lần hai bị từ chối 23505', async () => {
      const accountId = await insertAccount();
      await insertStep({ account_id: accountId, step: 'group', status: 'pending' });

      const failure = await failureOf(insertStep({ account_id: accountId, step: 'group', status: 'done' }));

      expect(failure).toMatchObject({ code: '23505', constraint: 'provisioning_step_pkey' });
      expect((await indexesOf('provisioning_step')).filter((index) => index.primary)).toEqual([
        { name: 'provisioning_step_pkey', unique: true, primary: true, columns: ['account_id', 'step'] },
      ]);
    });

    it('DM-19: đủ sáu bước của cùng account ghi được; step hoặc status ngoài enum bị từ chối 22P02', async () => {
      const accountId = await insertAccount();
      for (const step of ['group', 'send_as', 'calendar', 'drive_folder', 'probe_inbound', 'probe_outbound']) {
        await insertStep({ account_id: accountId, step, status: 'pending' });
      }
      const other = await insertAccount();

      expect(await count('SELECT 1 FROM provisioning_step WHERE account_id = $1', [accountId])).toBe(6);
      expect(await failureOf(insertStep({ account_id: other, step: 'mailbox', status: 'pending' }))).toMatchObject({
        code: '22P02',
      });
      expect(await failureOf(insertStep({ account_id: other, step: 'group', status: 'running' }))).toMatchObject({
        code: '22P02',
      });
    });

    it('DM-19: thiếu status bị từ chối 23502; bước đang chạy ghi được với first_call_at, finished_at, error_text NULL', async () => {
      const accountId = await insertAccount();

      expect(await failureOf(insertStep({ account_id: accountId, step: 'group' }))).toMatchObject({ code: '23502' });
      const row = await insertStep({ account_id: accountId, step: 'group', status: 'pending' });
      expect(row).toMatchObject({ first_call_at: null, finished_at: null, error_text: null });
    });

    it('DM-19: bước failed lưu error_text và mốc first_call_at, finished_at', async () => {
      const accountId = await insertAccount();
      await query(
        `INSERT INTO provisioning_step (account_id, step, status, first_call_at, finished_at, error_text)
         VALUES ($1, 'calendar', 'failed', now(), now(), 'google tu choi')`,
        [accountId],
      );

      const row = await query(
        `SELECT status, error_text, first_call_at BETWEEN now() - interval '1 minute' AND now() AS started,
                finished_at BETWEEN now() - interval '1 minute' AND now() AS ended
         FROM provisioning_step WHERE account_id = $1`,
        [accountId],
      );

      expect(row.rows[0]).toEqual({ status: 'failed', error_text: 'google tu choi', started: true, ended: true });
    });

    it('DM-19: khóa ngoại account_id ON DELETE CASCADE', async () => {
      expect(await foreignKeysOf('provisioning_step')).toEqual([
        { conname: 'provisioning_step_account_id_fkey', confdeltype: 'c', target: 'account', columns: ['account_id'] },
      ]);
    });

    it('DM-19: account_id không có trong account bị từ chối 23503', async () => {
      expect(await failureOf(insertStep({ account_id: MISSING_ID, step: 'group', status: 'pending' }))).toMatchObject({
        code: '23503',
        constraint: 'provisioning_step_account_id_fkey',
      });
    });

    it('DM-19: xóa account kéo theo mọi bước của account đó, bước của account khác còn nguyên', async () => {
      const gone = await insertAccount();
      const kept = await insertAccount();
      await insertStep({ account_id: gone, step: 'group', status: 'done' });
      await insertStep({ account_id: gone, step: 'send_as', status: 'failed' });
      await insertStep({ account_id: kept, step: 'group', status: 'done' });

      await query('DELETE FROM account WHERE id = $1', [gone]);

      expect(await count('SELECT 1 FROM provisioning_step WHERE account_id = $1', [gone])).toBe(0);
      expect(await count('SELECT 1 FROM provisioning_step WHERE account_id = $1', [kept])).toBe(1);
    });
  });

  describe('DM-20 cleanup_leftover', () => {
    it('DM-20: id uuid PRIMARY KEY có DEFAULT gen_random_uuid(), hai dòng ra hai id khác nhau', async () => {
      expect(await columnOf('cleanup_leftover', 'id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect((await columnOf('cleanup_leftover', 'id'))?.column_default).toMatch(/gen_random_uuid\(\)/);
      expect((await indexesOf('cleanup_leftover')).filter((index) => index.primary)).toEqual([
        { name: 'cleanup_leftover_pkey', unique: true, primary: true, columns: ['id'] },
      ]);
      const accountId = await insertAccount();
      const first = (await insertLeftover({ account_id: accountId, detail: 'a' })) as { id: string };
      const second = (await insertLeftover({ account_id: accountId, detail: 'b' })) as { id: string };
      expect(first.id).not.toBe(second.id);
    });

    it('DM-20: enum cleanup_leftover_resource gồm group, plain_alias, send_as, linked_google_account', async () => {
      expect(await enumLabels('cleanup_leftover_resource')).toEqual([
        'group',
        'plain_alias',
        'send_as',
        'linked_google_account',
      ]);
      expect(await columnOf('cleanup_leftover', 'resource')).toMatchObject({
        udt_name: 'cleanup_leftover_resource',
        is_nullable: 'NO',
      });
    });

    it('DM-20: resource ngoài enum bị từ chối 22P02', async () => {
      const accountId = await insertAccount();

      expect(await failureOf(insertLeftover({ account_id: accountId, resource: 'calendar' }))).toMatchObject({
        code: '22P02',
      });
    });

    it('DM-20: detail text NOT NULL, thiếu bị từ chối 23502', async () => {
      const accountId = await insertAccount();

      expect(await columnOf('cleanup_leftover', 'detail')).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
      expect(await failureOf(insertLeftover({ account_id: accountId, detail: null }))).toMatchObject({
        code: '23502',
      });
    });

    it('DM-20: last_error text NULL, updated_at timestamptz NOT NULL DEFAULT now()', async () => {
      expect(await columnOf('cleanup_leftover', 'last_error')).toMatchObject({
        data_type: 'text',
        is_nullable: 'YES',
        column_default: null,
      });
      expect(await columnOf('cleanup_leftover', 'updated_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      });
    });

    it('DM-20: account_id NOT NULL', async () => {
      expect(await columnOf('cleanup_leftover', 'account_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect(await failureOf(insertLeftover({ account_id: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-20: UNIQUE (account_id, resource, detail) theo đúng thứ tự cột', async () => {
      const unique = (await indexesOf('cleanup_leftover')).filter((index) => index.unique && !index.primary);

      expect(unique).toEqual([
        {
          name: 'cleanup_leftover_account_id_resource_detail_key',
          unique: true,
          primary: false,
          columns: ['account_id', 'resource', 'detail'],
        },
      ]);
    });

    it('DM-20: cùng account và cùng resource nhưng detail khác ghi được hai dòng', async () => {
      const accountId = await insertAccount();
      const hubA = address('hub-a');
      const hubB = address('hub-b');

      await insertLeftover({ account_id: accountId, resource: 'plain_alias', detail: `${hubA}/${address('x')}` });
      await insertLeftover({ account_id: accountId, resource: 'plain_alias', detail: `${hubB}/${address('x')}` });

      expect(await count('SELECT 1 FROM cleanup_leftover WHERE account_id = $1', [accountId])).toBe(2);
    });

    it('DM-20: cùng account, resource và detail lần hai bị từ chối 23505 ở cleanup_leftover_account_id_resource_detail_key', async () => {
      const accountId = await insertAccount();
      await insertLeftover({ account_id: accountId, resource: 'send_as', detail: 'h/x' });

      const failure = await failureOf(insertLeftover({ account_id: accountId, resource: 'send_as', detail: 'h/x' }));

      expect(failure).toMatchObject({
        code: '23505',
        constraint: 'cleanup_leftover_account_id_resource_detail_key',
      });
    });

    it('DM-20: cùng detail nhưng khác resource, hoặc khác account, ghi được', async () => {
      const first = await insertAccount();
      const second = await insertAccount();

      await insertLeftover({ account_id: first, resource: 'group', detail: 'g' });
      await insertLeftover({ account_id: first, resource: 'linked_google_account', detail: 'g' });
      await insertLeftover({ account_id: second, resource: 'group', detail: 'g' });

      expect(await count('SELECT 1 FROM cleanup_leftover')).toBe(3);
    });

    it('DM-20: lần xóa sau chỉ cập nhật last_error và updated_at, không thêm dòng (ON CONFLICT trên khóa UNIQUE)', async () => {
      const accountId = await insertAccount();
      const upsert = (error: string) =>
        query(
          `INSERT INTO cleanup_leftover (account_id, resource, detail, last_error) VALUES ($1, 'group', 'g', $2)
           ON CONFLICT (account_id, resource, detail) DO UPDATE SET last_error = EXCLUDED.last_error, updated_at = now()`,
          [accountId, error],
        );

      await upsert('lan mot');
      await upsert('lan hai');

      const rows = await query('SELECT last_error FROM cleanup_leftover WHERE account_id = $1', [accountId]);
      expect(rows.rows).toEqual([{ last_error: 'lan hai' }]);
    });

    it('DM-20: chỉ mục account_id (không unique) riêng cho khóa ngoại', async () => {
      const plain = (await indexesOf('cleanup_leftover')).filter((index) => !index.unique);

      expect(plain).toEqual([
        { name: 'cleanup_leftover_account_id_idx', unique: false, primary: false, columns: ['account_id'] },
      ]);
    });

    it('DM-20: khóa ngoại account_id ON DELETE RESTRICT', async () => {
      expect(await foreignKeysOf('cleanup_leftover')).toEqual([
        { conname: 'cleanup_leftover_account_id_fkey', confdeltype: 'r', target: 'account', columns: ['account_id'] },
      ]);
    });

    it('DM-20: account_id không có trong account bị từ chối 23503', async () => {
      expect(await failureOf(insertLeftover({ account_id: MISSING_ID }))).toMatchObject({
        code: '23503',
        constraint: 'cleanup_leftover_account_id_fkey',
      });
    });

    it('DM-20: DELETE FROM account lỗi 23503 khi còn tài nguyên sót, account và dòng sót còn nguyên', async () => {
      const accountId = await insertAccount();
      await insertLeftover({ account_id: accountId });

      const failure = await failureOf(query('DELETE FROM account WHERE id = $1', [accountId]));

      expect(failure).toMatchObject({ code: '23503', constraint: 'cleanup_leftover_account_id_fkey' });
      expect(await count('SELECT 1 FROM account WHERE id = $1', [accountId])).toBe(1);
      expect(await count('SELECT 1 FROM cleanup_leftover WHERE account_id = $1', [accountId])).toBe(1);
    });

    it('DM-20: xóa dòng sót theo id xong thì xóa được account', async () => {
      const accountId = await insertAccount();
      const row = (await insertLeftover({ account_id: accountId })) as { id: string };

      await query('DELETE FROM cleanup_leftover WHERE id = $1', [row.id]);
      await query('DELETE FROM account WHERE id = $1', [accountId]);

      expect(await count('SELECT 1 FROM account WHERE id = $1', [accountId])).toBe(0);
    });
  });

  describe('DM-21 announcement và announcement_failure', () => {
    it('DM-21: announcement.id uuid PRIMARY KEY có DEFAULT gen_random_uuid()', async () => {
      expect(await columnOf('announcement', 'id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect((await columnOf('announcement', 'id'))?.column_default).toMatch(/gen_random_uuid\(\)/);
      expect((await indexesOf('announcement')).filter((index) => index.primary)).toEqual([
        { name: 'announcement_pkey', unique: true, primary: true, columns: ['id'] },
      ]);
    });

    it('DM-21: subject và body text NOT NULL, thiếu bị từ chối 23502', async () => {
      for (const name of ['subject', 'body']) {
        expect(await columnOf('announcement', name)).toMatchObject({ data_type: 'text', is_nullable: 'NO' });
        expect(await failureOf(insertAnnouncement({ [name]: null }))).toMatchObject({ code: '23502' });
      }
    });

    it('DM-21: recipient_count integer NOT NULL không mặc định, sent_count integer NOT NULL DEFAULT 0', async () => {
      expect(await columnOf('announcement', 'recipient_count')).toMatchObject({
        data_type: 'integer',
        is_nullable: 'NO',
        column_default: null,
      });
      expect(await columnOf('announcement', 'sent_count')).toMatchObject({
        data_type: 'integer',
        is_nullable: 'NO',
        column_default: '0',
      });
      expect(await failureOf(insertAnnouncement({ recipient_count: null }))).toMatchObject({ code: '23502' });
      expect(await failureOf(insertAnnouncement({ sent_count: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-21: không ghi sent_count thì là 0; created_at mặc định là lúc ghi (so với now() của DB, trong một phút)', async () => {
      const id = await insertAnnouncement();

      const row = await query("SELECT sent_count, created_at BETWEEN now() - interval '1 minute' AND now() AS same FROM announcement WHERE id = $1", [id]);

      expect(row.rows[0]).toEqual({ sent_count: 0, same: true });
      expect(await columnOf('announcement', 'created_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      });
    });

    it('DM-21: admin_id uuid NULL được nhận', async () => {
      expect(await columnOf('announcement', 'admin_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'YES' });
      const id = await insertAnnouncement({ admin_id: null });

      expect((await query('SELECT admin_id FROM announcement WHERE id = $1', [id])).rows[0]).toEqual({
        admin_id: null,
      });
    });

    it('DM-21: không UNIQUE theo admin: hai đợt của cùng admin ghi được (cùng hay khác nội dung)', async () => {
      const adminId = await insertAccount({ role: 'admin' });

      await insertAnnouncement({ admin_id: adminId, subject: 'A', body: 'B' });
      await insertAnnouncement({ admin_id: adminId, subject: 'A', body: 'B' });
      await insertAnnouncement({ admin_id: adminId, subject: 'C', body: 'D' });

      expect(await count('SELECT 1 FROM announcement WHERE admin_id = $1', [adminId])).toBe(3);
      const unique = (await indexesOf('announcement')).filter((index) => index.unique && !index.primary);
      expect(unique).toEqual([]);
    });

    it('DM-21: không có cột finished_at hay trạng thái đang gửi', async () => {
      expect(await columnNames('announcement')).not.toContain('finished_at');
      expect(await columnNames('announcement')).not.toContain('state');
      expect(await columnNames('announcement')).not.toContain('status');
    });

    it('DM-21: khóa ngoại admin_id ON DELETE SET NULL', async () => {
      expect(await foreignKeysOf('announcement')).toEqual([
        { conname: 'announcement_admin_id_fkey', confdeltype: 'n', target: 'account', columns: ['admin_id'] },
      ]);
    });

    it('DM-21: admin_id không có trong account bị từ chối 23503', async () => {
      expect(await failureOf(insertAnnouncement({ admin_id: MISSING_ID }))).toMatchObject({
        code: '23503',
        constraint: 'announcement_admin_id_fkey',
      });
    });

    it('DM-21: xóa admin thì announcement còn nguyên với admin_id NULL, đợt của admin khác không đổi', async () => {
      const gone = await insertAccount({ role: 'admin' });
      const kept = await insertAccount({ role: 'admin' });
      const goneAnnouncement = await insertAnnouncement({ admin_id: gone, subject: 'Con lai' });
      const keptAnnouncement = await insertAnnouncement({ admin_id: kept });

      await query('DELETE FROM account WHERE id = $1', [gone]);

      const rows = await query('SELECT id, admin_id, subject FROM announcement ORDER BY subject');
      expect(rows.rows).toEqual(
        expect.arrayContaining([
          { id: goneAnnouncement, admin_id: null, subject: 'Con lai' },
          { id: keptAnnouncement, admin_id: kept, subject: 'Tieu de' },
        ]),
      );
      expect(rows.rowCount).toBe(2);
    });

    it('DM-21: announcement_failure.error_text text NOT NULL, thiếu bị từ chối 23502', async () => {
      const announcementId = await insertAnnouncement();
      const accountId = await insertAccount();

      expect(await columnOf('announcement_failure', 'error_text')).toMatchObject({
        data_type: 'text',
        is_nullable: 'NO',
      });
      expect(
        await failureOf(insertFailure({ announcement_id: announcementId, account_id: accountId, error_text: null })),
      ).toMatchObject({ code: '23502' });
    });

    it('DM-21: announcement_failure khóa chính (announcement_id, account_id) theo đúng thứ tự cột', async () => {
      expect((await indexesOf('announcement_failure')).filter((index) => index.primary)).toEqual([
        {
          name: 'announcement_failure_pkey',
          unique: true,
          primary: true,
          columns: ['announcement_id', 'account_id'],
        },
      ]);
    });

    it('DM-21: cùng đợt và cùng alias lần hai bị từ chối 23505; cùng alias ở đợt khác và khác alias cùng đợt ghi được', async () => {
      const first = await insertAnnouncement();
      const second = await insertAnnouncement();
      const alias = await insertAccount();
      const otherAlias = await insertAccount();
      await insertFailure({ announcement_id: first, account_id: alias });

      const failure = await failureOf(insertFailure({ announcement_id: first, account_id: alias }));

      expect(failure).toMatchObject({ code: '23505', constraint: 'announcement_failure_pkey' });
      await insertFailure({ announcement_id: second, account_id: alias });
      await insertFailure({ announcement_id: first, account_id: otherAlias });
      expect(await count('SELECT 1 FROM announcement_failure')).toBe(3);
    });

    it('DM-21: chỉ mục account_id (không unique) cho khóa ngoại account_id', async () => {
      const plain = (await indexesOf('announcement_failure')).filter((index) => !index.primary);

      expect(plain).toEqual([
        { name: 'announcement_failure_account_id_idx', unique: false, primary: false, columns: ['account_id'] },
      ]);
    });

    it('DM-21: announcement_failure có hai khóa ngoại cùng ON DELETE CASCADE', async () => {
      expect(await foreignKeysOf('announcement_failure')).toEqual([
        {
          conname: 'announcement_failure_account_id_fkey',
          confdeltype: 'c',
          target: 'account',
          columns: ['account_id'],
        },
        {
          conname: 'announcement_failure_announcement_id_fkey',
          confdeltype: 'c',
          target: 'announcement',
          columns: ['announcement_id'],
        },
      ]);
    });

    it('DM-21: announcement_id hoặc account_id không có trong bảng cha bị từ chối 23503', async () => {
      const announcementId = await insertAnnouncement();
      const accountId = await insertAccount();

      expect(
        await failureOf(insertFailure({ announcement_id: MISSING_ID, account_id: accountId })),
      ).toMatchObject({ code: '23503', constraint: 'announcement_failure_announcement_id_fkey' });
      expect(
        await failureOf(insertFailure({ announcement_id: announcementId, account_id: MISSING_ID })),
      ).toMatchObject({ code: '23503', constraint: 'announcement_failure_account_id_fkey' });
    });

    it('DM-21: xóa announcement kéo theo mọi announcement_failure của đợt đó, đợt khác còn nguyên', async () => {
      const gone = await insertAnnouncement();
      const kept = await insertAnnouncement();
      const alias = await insertAccount();
      await insertFailure({ announcement_id: gone, account_id: alias });
      await insertFailure({ announcement_id: gone, account_id: await insertAccount() });
      await insertFailure({ announcement_id: kept, account_id: alias });

      await query('DELETE FROM announcement WHERE id = $1', [gone]);

      expect(await count('SELECT 1 FROM announcement_failure WHERE announcement_id = $1', [gone])).toBe(0);
      expect(await count('SELECT 1 FROM announcement_failure WHERE announcement_id = $1', [kept])).toBe(1);
    });

    it('DM-21: xóa account kéo theo announcement_failure của account đó, announcement còn nguyên', async () => {
      const announcementId = await insertAnnouncement();
      const gone = await insertAccount();
      const kept = await insertAccount();
      await insertFailure({ announcement_id: announcementId, account_id: gone });
      await insertFailure({ announcement_id: announcementId, account_id: kept });

      await query('DELETE FROM account WHERE id = $1', [gone]);

      expect(await count('SELECT 1 FROM announcement_failure WHERE account_id = $1', [gone])).toBe(0);
      expect(await count('SELECT 1 FROM announcement_failure WHERE account_id = $1', [kept])).toBe(1);
      expect(await count('SELECT 1 FROM announcement WHERE id = $1', [announcementId])).toBe(1);
    });
  });

  describe('DM-22 reconciliation_run và reconciliation_item', () => {
    it('DM-22: reconciliation_run.id uuid PRIMARY KEY có DEFAULT gen_random_uuid()', async () => {
      expect(await columnOf('reconciliation_run', 'id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect((await columnOf('reconciliation_run', 'id'))?.column_default).toMatch(/gen_random_uuid\(\)/);
      expect((await indexesOf('reconciliation_run')).filter((index) => index.primary)).toEqual([
        { name: 'reconciliation_run_pkey', unique: true, primary: true, columns: ['id'] },
      ]);
    });

    it('DM-22: started_at timestamptz NOT NULL DEFAULT now(), mặc định là lúc ghi (so với now() của DB, trong một phút)', async () => {
      expect(await columnOf('reconciliation_run', 'started_at')).toMatchObject({
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      });
      const id = await insertRun();

      const row = await query("SELECT started_at BETWEEN now() - interval '1 minute' AND now() AS same FROM reconciliation_run WHERE id = $1", [id]);

      expect(row.rows[0]).toEqual({ same: true });
    });

    it('DM-22: enum reconciliation_trigger gồm manual và daily; trigger NOT NULL; giá trị ngoài enum bị từ chối 22P02', async () => {
      expect(await enumLabels('reconciliation_trigger')).toEqual(['manual', 'daily']);
      expect(await columnOf('reconciliation_run', 'trigger')).toMatchObject({
        udt_name: 'reconciliation_trigger',
        is_nullable: 'NO',
      });
      expect(await failureOf(insertRun({ trigger: 'hourly' }))).toMatchObject({ code: '22P02' });
      expect(await failureOf(insertRun({ trigger: null }))).toMatchObject({ code: '23502' });
      await insertRun({ trigger: 'daily' });
    });

    it('DM-22: reconciliation_item.id uuid PRIMARY KEY có DEFAULT gen_random_uuid(), hai dòng ra hai id khác nhau', async () => {
      expect(await columnOf('reconciliation_item', 'id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect((await columnOf('reconciliation_item', 'id'))?.column_default).toMatch(/gen_random_uuid\(\)/);
      expect((await indexesOf('reconciliation_item')).filter((index) => index.primary)).toEqual([
        { name: 'reconciliation_item_pkey', unique: true, primary: true, columns: ['id'] },
      ]);
      const runId = await insertRun();
      const hubId = await insertHub();
      const first = (await insertItem({ run_id: runId, hub_id: hubId })) as { id: string };
      const second = (await insertItem({ run_id: runId, hub_id: hubId })) as { id: string };
      expect(first.id).not.toBe(second.id);
    });

    it('DM-22: kind enum reconciliation_item_kind gồm google_only, app_only, stored_load_mismatch; NOT NULL', async () => {
      expect(await enumLabels('reconciliation_item_kind')).toEqual(['google_only', 'app_only', 'stored_load_mismatch']);
      expect(await columnOf('reconciliation_item', 'kind')).toMatchObject({
        udt_name: 'reconciliation_item_kind',
        is_nullable: 'NO',
      });
      const runId = await insertRun();
      const hubId = await insertHub();
      expect(await failureOf(insertItem({ run_id: runId, hub_id: hubId, kind: 'other' }))).toMatchObject({
        code: '22P02',
      });
    });

    it('DM-22: run_id và hub_id uuid NOT NULL', async () => {
      expect(await columnOf('reconciliation_item', 'run_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      expect(await columnOf('reconciliation_item', 'hub_id')).toMatchObject({ data_type: 'uuid', is_nullable: 'NO' });
      const runId = await insertRun();
      const hubId = await insertHub();
      expect(await failureOf(insertItem({ run_id: null, hub_id: hubId }))).toMatchObject({ code: '23502' });
      expect(await failureOf(insertItem({ run_id: runId, hub_id: null }))).toMatchObject({ code: '23502' });
    });

    it('DM-22: address, app_value, google_value là text NULL; acknowledged_by uuid NULL; acknowledged_at timestamptz NULL, đều không mặc định', async () => {
      for (const [name, type] of [
        ['address', 'text'],
        ['app_value', 'text'],
        ['google_value', 'text'],
        ['acknowledged_by', 'uuid'],
        ['acknowledged_at', 'timestamp with time zone'],
      ] as const) {
        expect(await columnOf('reconciliation_item', name)).toMatchObject({
          data_type: type,
          is_nullable: 'YES',
          column_default: null,
        });
      }
    });

    it('DM-22: dòng mới ghi chưa xác nhận: acknowledged_by và acknowledged_at NULL, app_value và google_value có thể NULL', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();

      const row = await insertItem({ run_id: runId, hub_id: hubId });

      expect(row).toMatchObject({
        acknowledged_by: null,
        acknowledged_at: null,
        app_value: null,
        google_value: null,
      });
    });

    it('DM-22: CHECK chiều một: kind = stored_load_mismatch mà address không NULL bị từ chối 23514', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();

      const failure = await failureOf(
        insertItem({ run_id: runId, hub_id: hubId, kind: 'stored_load_mismatch', address: address('x') }),
      );

      expect(failure).toMatchObject({ code: '23514', constraint: 'reconciliation_item_address_kind_check' });
    });

    it('DM-22: CHECK chiều hai: kind google_only hoặc app_only mà address NULL bị từ chối 23514', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();

      for (const kind of ['google_only', 'app_only']) {
        const failure = await failureOf(insertItem({ run_id: runId, hub_id: hubId, kind, address: null }));
        expect(failure).toMatchObject({ code: '23514', constraint: 'reconciliation_item_address_kind_check' });
      }
    });

    it('DM-22: CHECK nhận hai tổ hợp hợp lệ: stored_load_mismatch với address NULL và google_only, app_only với address', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();

      await insertItem({
        run_id: runId,
        hub_id: hubId,
        kind: 'stored_load_mismatch',
        address: null,
        app_value: '4',
        google_value: '5',
      });
      await insertItem({ run_id: runId, hub_id: hubId, kind: 'google_only', address: address('g'), google_value: '1' });
      await insertItem({ run_id: runId, hub_id: hubId, kind: 'app_only', address: address('p'), app_value: '1' });

      expect(await count('SELECT 1 FROM reconciliation_item WHERE run_id = $1', [runId])).toBe(3);
    });

    it('DM-22: CHECK cũng chặn UPDATE đưa dòng sang tổ hợp sai', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();
      const row = (await insertItem({ run_id: runId, hub_id: hubId })) as { id: string };

      const failure = await failureOf(
        query(`UPDATE reconciliation_item SET address = NULL WHERE id = $1`, [row.id]),
      );

      expect(failure).toMatchObject({ code: '23514', constraint: 'reconciliation_item_address_kind_check' });
    });

    it('DM-22: xác nhận một chênh lệch ghi được acknowledged_by và acknowledged_at', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();
      const adminId = await insertAccount({ role: 'admin' });
      const row = (await insertItem({ run_id: runId, hub_id: hubId })) as { id: string };

      await query(`UPDATE reconciliation_item SET acknowledged_by = $2, acknowledged_at = now() WHERE id = $1`, [
        row.id,
        adminId,
      ]);

      const after = await query(
        `SELECT acknowledged_by, acknowledged_at BETWEEN now() - interval '1 minute' AND now() AS at_now
         FROM reconciliation_item WHERE id = $1`,
        [row.id],
      );
      expect(after.rows[0]).toEqual({ acknowledged_by: adminId, at_now: true });
    });

    it('DM-22: chỉ mục run_id (không unique)', async () => {
      const plain = (await indexesOf('reconciliation_item')).filter((index) => !index.primary);

      expect(plain).toEqual([
        { name: 'reconciliation_item_run_id_idx', unique: false, primary: false, columns: ['run_id'] },
      ]);
    });

    it('DM-22: khóa ngoại run_id ON DELETE CASCADE, hub_id ON DELETE RESTRICT, acknowledged_by ON DELETE SET NULL', async () => {
      expect(await foreignKeysOf('reconciliation_item')).toEqual([
        {
          conname: 'reconciliation_item_acknowledged_by_fkey',
          confdeltype: 'n',
          target: 'account',
          columns: ['acknowledged_by'],
        },
        { conname: 'reconciliation_item_hub_id_fkey', confdeltype: 'r', target: 'hub', columns: ['hub_id'] },
        {
          conname: 'reconciliation_item_run_id_fkey',
          confdeltype: 'c',
          target: 'reconciliation_run',
          columns: ['run_id'],
        },
      ]);
    });

    it('DM-22: run_id, hub_id hoặc acknowledged_by không có trong bảng cha bị từ chối 23503', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();

      expect(await failureOf(insertItem({ run_id: MISSING_ID, hub_id: hubId }))).toMatchObject({
        code: '23503',
        constraint: 'reconciliation_item_run_id_fkey',
      });
      expect(await failureOf(insertItem({ run_id: runId, hub_id: MISSING_ID }))).toMatchObject({
        code: '23503',
        constraint: 'reconciliation_item_hub_id_fkey',
      });
      expect(await failureOf(insertItem({ run_id: runId, hub_id: hubId, acknowledged_by: MISSING_ID }))).toMatchObject({
        code: '23503',
        constraint: 'reconciliation_item_acknowledged_by_fkey',
      });
    });

    it('DM-22: xóa reconciliation_run kéo theo mọi dòng của lượt đó, lượt khác còn nguyên', async () => {
      const gone = await insertRun();
      const kept = await insertRun({ trigger: 'daily' });
      const hubId = await insertHub();
      await insertItem({ run_id: gone, hub_id: hubId });
      await insertItem({ run_id: gone, hub_id: hubId, kind: 'app_only' });
      await insertItem({ run_id: kept, hub_id: hubId });

      await query('DELETE FROM reconciliation_run WHERE id = $1', [gone]);

      expect(await count('SELECT 1 FROM reconciliation_item WHERE run_id = $1', [gone])).toBe(0);
      expect(await count('SELECT 1 FROM reconciliation_item WHERE run_id = $1', [kept])).toBe(1);
    });

    it('DM-22: xóa hub còn dòng đối soát bị từ chối 23503, hub và dòng còn nguyên', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();
      await insertItem({ run_id: runId, hub_id: hubId });

      const failure = await failureOf(query('DELETE FROM hub WHERE id = $1', [hubId]));

      expect(failure).toMatchObject({ code: '23503', constraint: 'reconciliation_item_hub_id_fkey' });
      expect(await count('SELECT 1 FROM hub WHERE id = $1', [hubId])).toBe(1);
      expect(await count('SELECT 1 FROM reconciliation_item WHERE hub_id = $1', [hubId])).toBe(1);
    });

    it('DM-22: xóa admin đã xác nhận thì dòng còn nguyên, acknowledged_by NULL và acknowledged_at giữ nguyên', async () => {
      const runId = await insertRun();
      const hubId = await insertHub();
      const adminId = await insertAccount({ role: 'admin' });
      const row = (await insertItem({ run_id: runId, hub_id: hubId })) as { id: string };
      await query(`UPDATE reconciliation_item SET acknowledged_by = $2, acknowledged_at = now() WHERE id = $1`, [
        row.id,
        adminId,
      ]);

      await query('DELETE FROM account WHERE id = $1', [adminId]);

      const after = await query(
        `SELECT acknowledged_by, acknowledged_at IS NOT NULL AS acknowledged FROM reconciliation_item WHERE id = $1`,
        [row.id],
      );
      expect(after.rows).toEqual([{ acknowledged_by: null, acknowledged: true }]);
    });
  });
});
