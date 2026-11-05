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

const TABLES = ['alias_calendar', 'event_guest', 'calendar_applied_invitation', 'calendar_pending_email'] as const;
type Table = (typeof TABLES)[number];

// Chỉ áp dụng 0001 (account) và 0041 để test không phụ thuộc migration khác.
describe('migration 0041 lịch (DSN-2/DM-01, DM-08, DM-13, DM-15)', () => {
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
    alias_calendar: (account) => ({ account_id: account, calendar_id: 'cal-0001' }),
    event_guest: (account) => ({ account_id: account, ical_uid: 'uid-0001', address: address('khach') }),
    calendar_applied_invitation: (account) => ({ account_id: account, gmail_message_id: 'gmail-0001', status: 'applied' }),
    calendar_pending_email: (account) => ({
      account_id: account,
      event_id: 'event-0001',
      kind: 'request',
      recipients: [address('khach')],
    }),
  };

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0041-'));
    for (const file of ['0001_hub_account.sql', '0041_calendar.sql']) {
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

  it('DM-01, DM-08, DM-13, DM-15: áp dụng tệp 0041_calendar', async () => {
    const applied = await query('SELECT version, name FROM schema_migration ORDER BY version');
    expect(applied.rows).toEqual([
      { version: '0001', name: 'hub_account' },
      { version: '0041', name: 'calendar' },
    ]);
  });

  it('DM-01: alias_calendar đúng cột, khóa chính account_id', async () => {
    expect(await columns('alias_calendar')).toEqual([
      ['account_id', 'uuid', 'NO', null],
      ['calendar_id', 'text', 'NO', null],
      ['created_at', 'timestamptz', 'NO', 'now()'],
    ]);
    expect(await primaryKey('alias_calendar')).toEqual(['account_id']);
  });

  it('DM-08: event_guest đúng cột, khóa chính (account_id, ical_uid, address)', async () => {
    expect(await columns('event_guest')).toEqual([
      ['account_id', 'uuid', 'NO', null],
      ['ical_uid', 'text', 'NO', null],
      ['address', 'text', 'NO', null],
    ]);
    expect(await primaryKey('event_guest')).toEqual(['account_id', 'ical_uid', 'address']);
  });

  it('DM-13: calendar_applied_invitation đúng cột, khóa chính (account_id, gmail_message_id)', async () => {
    expect(await columns('calendar_applied_invitation')).toEqual([
      ['account_id', 'uuid', 'NO', null],
      ['gmail_message_id', 'text', 'NO', null],
      ['status', 'calendar_invitation_status', 'NO', null],
      ['reported_at', 'timestamptz', 'YES', null],
      ['updated_at', 'timestamptz', 'NO', 'now()'],
    ]);
    expect(await primaryKey('calendar_applied_invitation')).toEqual(['account_id', 'gmail_message_id']);
  });

  it('DM-15: calendar_pending_email đúng cột, khóa chính id', async () => {
    expect(await columns('calendar_pending_email')).toEqual([
      ['id', 'uuid', 'NO', 'gen_random_uuid()'],
      ['account_id', 'uuid', 'NO', null],
      ['event_id', 'text', 'NO', null],
      ['kind', 'calendar_pending_email_kind', 'NO', null],
      ['scope_date', 'date', 'YES', null],
      ['recipients', '_text', 'NO', null],
      ['created_at', 'timestamptz', 'NO', 'now()'],
    ]);
    expect(await primaryKey('calendar_pending_email')).toEqual(['id']);
  });

  it.each(TABLES)('DM-01, DM-08, DM-13, DM-15: %s.account_id trỏ tới account, ON DELETE CASCADE', async (table) => {
    expect(await foreignKeys(table)).toEqual([
      { name: `${table}_account_id_fkey`, target: 'account', local_column: 'account_id', referenced_column: 'id', on_delete: 'c' },
    ]);
    const failure = await failureOf(insertRow(table, rowOf[table](MISSING_UUID)));
    expect(failure).toMatchObject({ code: '23503', constraint: `${table}_account_id_fkey` });
  });

  it.each(TABLES)('DM-01, DM-08, DM-13, DM-15: xóa account xóa dòng %s của nó, dòng account khác còn', async (table) => {
    const [gone, kept] = [await insertAccount(), await insertAccount()];
    await insertRow(table, rowOf[table](gone));
    await insertRow(table, rowOf[table](kept));
    await query('DELETE FROM account WHERE id = $1', [gone]);
    expect((await query(`SELECT account_id FROM ${table}`)).rows).toEqual([{ account_id: kept }]);
  });

  it.each(['alias_calendar', 'event_guest', 'calendar_applied_invitation'] as const)(
    'DM-01, DM-08, DM-13: %s trùng khóa chính bị từ chối (23505)',
    async (table) => {
      const account = await insertAccount();
      await insertRow(table, rowOf[table](account));
      const failure = await failureOf(insertRow(table, rowOf[table](account)));
      expect(failure).toMatchObject({ code: '23505', constraint: `${table}_pkey` });
    },
  );

  it('DM-13: status là enum applied, temporary, discarded; giá trị khác bị từ chối (22P02)', async () => {
    expect(await enumLabels('calendar_invitation_status')).toEqual(['applied', 'temporary', 'discarded']);
    const account = await insertAccount();
    const row = { ...rowOf.calendar_applied_invitation(account), status: 'reported' };
    expect((await failureOf(insertRow('calendar_applied_invitation', row))).code).toBe('22P02');
  });

  it('DM-15: kind là enum request, update, cancel, reply; giá trị khác bị từ chối (22P02)', async () => {
    expect(await enumLabels('calendar_pending_email_kind')).toEqual(['request', 'update', 'cancel', 'reply']);
    const account = await insertAccount();
    const row = { ...rowOf.calendar_pending_email(account), kind: 'invite' };
    expect((await failureOf(insertRow('calendar_pending_email', row))).code).toBe('22P02');
  });

  it('DM-15: recipients bắt buộc (23502); hai dòng cùng sự kiện có id riêng', async () => {
    const account = await insertAccount();
    const missing = { ...rowOf.calendar_pending_email(account), recipients: null };
    expect((await failureOf(insertRow('calendar_pending_email', missing))).code).toBe('23502');
    const first = await insertRow('calendar_pending_email', rowOf.calendar_pending_email(account));
    const second = await insertRow('calendar_pending_email', {
      ...rowOf.calendar_pending_email(account),
      kind: 'cancel',
      scope_date: '2026-11-20',
    });
    expect(first.id).not.toEqual(second.id);
  });
});
