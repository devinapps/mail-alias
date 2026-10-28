import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;

interface ColumnRow {
  column_name: string;
  udt_name: string;
  is_nullable: 'YES' | 'NO';
  column_default: string | null;
}

interface Failure {
  code?: string;
  constraint?: string;
}

// Chỉ áp dụng đúng tệp 0009_ops.sql (chép sang thư mục riêng) để test không phụ thuộc migration khác.
describe('migration 0009 vận hành (DSN-1/CMP-13, DSN-1/DM-46)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  const columns = async (table: string): Promise<ColumnRow[]> =>
    (
      await pool.query<ColumnRow>(
        `SELECT column_name, udt_name, is_nullable, column_default
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1
          ORDER BY ordinal_position`,
        [table],
      )
    ).rows;

  const column = async (table: string, name: string): Promise<ColumnRow> => {
    const found = (await columns(table)).find((row) => row.column_name === name);
    if (!found) throw new Error(`Không có cột ${table}.${name}`);
    return found;
  };

  // SQLSTATE và tên constraint của câu lệnh; cả hai undefined khi câu lệnh thành công.
  const failure = async (sql: string, params: unknown[] = []): Promise<Failure> => {
    try {
      await pool.query(sql, params);
      return {};
    } catch (error) {
      const { code, constraint } = error as Failure;
      return { code, constraint };
    }
  };

  const INSERT_INCIDENT = `INSERT INTO alert_incident (subject_kind, subject, check_name, started_at, resolved_at)
    VALUES ($1, $2, $3, now(), $4)`;
  const open = (kind: string | null, subject: string | null, check: string | null): Promise<Failure> =>
    failure(INSERT_INCIDENT, [kind, subject, check, null]);
  const resolved = (kind: string, subject: string, check: string): Promise<Failure> =>
    failure(INSERT_INCIDENT, [kind, subject, check, new Date('2026-01-01T00:00:00Z')]);

  const INSERT_STATE = 'INSERT INTO resource_alert_state (metric, last_measured_at) VALUES ($1, now())';

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0009-'));
    copyFileSync(join(MIGRATIONS_DIR, '0009_ops.sql'), join(dir, '0009_ops.sql'));
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool.end();
    await database.drop();
    rmSync(dir, { recursive: true, force: true });
  }, STARTUP_TIMEOUT_MS);

  beforeEach(async () => {
    await pool.query('TRUNCATE job_run, alert_incident, resource_alert_state');
  });

  it('DM-46: áp dụng tệp 0009_ops và tạo ba bảng job_run, alert_incident, resource_alert_state', async () => {
    const applied = await pool.query('SELECT version, name FROM schema_migration');
    expect(applied.rows).toEqual([{ version: '0009', name: 'ops' }]);
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'
          AND table_name IN ('job_run', 'alert_incident', 'resource_alert_state') ORDER BY 1`,
    );
    expect(tables.rows).toEqual([
      { table_name: 'alert_incident' },
      { table_name: 'job_run' },
      { table_name: 'resource_alert_state' },
    ]);
  });

  describe('bảng job_run (CMP-13)', () => {
    it('CMP-13: đúng ba cột job, scheduled_for, finished_at, đều bắt buộc, không mặc định', async () => {
      const rows = await columns('job_run');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable, row.column_default])).toEqual([
        ['job', 'text', 'NO', null],
        ['scheduled_for', 'timestamptz', 'NO', null],
        ['finished_at', 'timestamptz', 'NO', null],
      ]);
    });

    it('CMP-13: thiếu job, scheduled_for hay finished_at bị từ chối (23502)', async () => {
      const insert = 'INSERT INTO job_run (job, scheduled_for, finished_at) VALUES ($1, $2, $3)';
      const at = new Date('2026-01-01T02:00:00Z');
      expect((await failure(insert, ['reconcile', at, at])).code).toBeUndefined();
      expect((await failure(insert, [null, at, at])).code).toBe('23502');
      expect((await failure(insert, ['reconcile', null, at])).code).toBe('23502');
      expect((await failure(insert, ['reconcile', at, null])).code).toBe('23502');
    });

    it('CMP-13: không có khóa chính hay UNIQUE (DSN-1 không đòi, CMP-13 và DEC-06 chỉ đòi "chưa có dòng"), một mốc lịch ghi được nhiều dòng', async () => {
      const keys = await pool.query(
        "SELECT conname FROM pg_constraint WHERE conrelid = 'job_run'::regclass AND contype IN ('p', 'u')",
      );
      expect(keys.rows).toEqual([]);
      const insert =
        "INSERT INTO job_run (job, scheduled_for, finished_at) VALUES ('reconcile', '2026-01-01T02:00:00Z', now())";
      expect((await failure(insert)).code).toBeUndefined();
      expect((await failure(insert)).code).toBeUndefined();
    });
  });

  describe('bảng alert_incident (DM-46)', () => {
    it('DM-46: đúng các cột của DM 0.1.2, không cột nào ngoài DM', async () => {
      const rows = await columns('alert_incident');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['id', 'uuid', 'NO'],
        ['subject_kind', 'text', 'NO'],
        ['subject', 'text', 'NO'],
        ['check_name', 'text', 'NO'],
        ['started_at', 'timestamptz', 'NO'],
        ['reminders_sent', 'int4', 'NO'],
        ['last_notified_at', 'timestamptz', 'YES'],
        ['resolved_at', 'timestamptz', 'YES'],
      ]);
    });

    it('DM-46: id là khóa chính uuid tự sinh', async () => {
      const pk = await pool.query(
        `SELECT a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'p' AND c.conrelid = 'alert_incident'::regclass`,
      );
      expect(pk.rows).toEqual([{ attname: 'id' }]);
      expect((await column('alert_incident', 'id')).column_default).toBe('gen_random_uuid()');
      await open('hub', '7', 'impersonation');
      await open('hub', '8', 'impersonation');
      const ids = await pool.query<{ id: string }>('SELECT id FROM alert_incident');
      expect(ids.rows).toHaveLength(2);
      expect(ids.rows[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect(ids.rows[0]?.id).not.toBe(ids.rows[1]?.id);
    });

    it.each(['hub', 'account', 'environment'])('DM-46: subject_kind nhận giá trị %s', async (kind) => {
      expect((await open(kind, 'x', 'cpu')).code).toBeUndefined();
    });

    it.each([['mailbox'], ['Hub'], ['']])(
      'DM-46: subject_kind "%s" ngoài ba giá trị bị từ chối (23514, alert_incident_subject_kind_check)',
      async (kind) => {
        expect(await open(kind, 'x', 'cpu')).toEqual({
          code: '23514',
          constraint: 'alert_incident_subject_kind_check',
        });
      },
    );

    it('DM-46: subject_kind, subject, check_name bắt buộc, NULL bị từ chối (23502)', async () => {
      expect((await open(null, 'x', 'cpu')).code).toBe('23502');
      expect((await open('hub', null, 'cpu')).code).toBe('23502');
      expect((await open('hub', 'x', null)).code).toBe('23502');
    });

    it('DM-46: started_at bắt buộc và không có DEFAULT, thiếu bị từ chối (23502)', async () => {
      const col = await column('alert_incident', 'started_at');
      expect([col.is_nullable, col.column_default]).toEqual(['NO', null]);
      const missing = await failure(
        "INSERT INTO alert_incident (subject_kind, subject, check_name) VALUES ('hub', '7', 'impersonation')",
      );
      expect(missing.code).toBe('23502');
    });

    it('DM-46: reminders_sent là integer mặc định 0', async () => {
      const col = await column('alert_incident', 'reminders_sent');
      expect([col.udt_name, col.is_nullable, col.column_default]).toEqual(['int4', 'NO', '0']);
      await open('hub', '7', 'impersonation');
      const row = await pool.query('SELECT reminders_sent FROM alert_incident');
      expect(row.rows).toEqual([{ reminders_sent: 0 }]);
    });

    it('DM-46: reminders_sent âm bị từ chối (23514, alert_incident_reminders_sent_check), 0 và dương thì được', async () => {
      await open('hub', '7', 'impersonation');
      const update = (n: number): Promise<Failure> => failure('UPDATE alert_incident SET reminders_sent = $1', [n]);
      expect(await update(-1)).toEqual({ code: '23514', constraint: 'alert_incident_reminders_sent_check' });
      expect((await update(0)).code).toBeUndefined();
      expect((await update(3)).code).toBeUndefined();
    });

    it('DM-46: last_notified_at và resolved_at cho phép NULL, không mặc định (NULL trước lần gửi đầu tiên)', async () => {
      for (const name of ['last_notified_at', 'resolved_at']) {
        const col = await column('alert_incident', name);
        expect([col.udt_name, col.is_nullable, col.column_default]).toEqual(['timestamptz', 'YES', null]);
      }
      await open('hub', '7', 'impersonation');
      const row = await pool.query('SELECT last_notified_at, resolved_at FROM alert_incident');
      expect(row.rows).toEqual([{ last_notified_at: null, resolved_at: null }]);
    });

    it('DM-46: không có khóa ngoại nào, sự cố còn sau khi hub hay tài khoản bị xóa', async () => {
      const fks = await pool.query(
        "SELECT conname FROM pg_constraint WHERE contype = 'f' AND conrelid = 'alert_incident'::regclass",
      );
      expect(fks.rows).toEqual([]);
      const referencing = await pool.query(
        "SELECT conname FROM pg_constraint WHERE contype = 'f' AND confrelid = 'alert_incident'::regclass",
      );
      expect(referencing.rows).toEqual([]);
      // subject là chuỗi tự do, không cần có hub hay tài khoản tương ứng.
      expect((await open('hub', 'khong-co-hub-nao', 'impersonation')).code).toBeUndefined();
    });

    it('DM-46: chỉ mục duy nhất từng phần trên (subject_kind, subject, check_name) WHERE resolved_at IS NULL', async () => {
      const defs = await pool.query<{ indexdef: string }>(
        `SELECT pg_get_indexdef(i.indexrelid) AS indexdef FROM pg_index i
          WHERE i.indrelid = 'alert_incident'::regclass AND i.indisunique AND NOT i.indisprimary`,
      );
      expect(defs.rows).toHaveLength(1);
      const def = defs.rows[0]?.indexdef ?? '';
      expect(def).toContain('UNIQUE INDEX');
      expect(def).toContain('(subject_kind, subject, check_name)');
      expect(def).toContain('WHERE (resolved_at IS NULL)');
    });

    it('DM-46: hai sự cố chưa resolved cùng khóa bị từ chối (23505, alert_incident_open_key)', async () => {
      expect((await open('hub', '7', 'impersonation')).code).toBeUndefined();
      expect(await open('hub', '7', 'impersonation')).toEqual({ code: '23505', constraint: 'alert_incident_open_key' });
    });

    it('DM-46: sự cố đã resolved không chặn sự cố mới cùng khóa, và nhiều sự cố đã resolved cùng khóa được', async () => {
      expect((await resolved('hub', '7', 'impersonation')).code).toBeUndefined();
      expect((await resolved('hub', '7', 'impersonation')).code).toBeUndefined();
      expect((await open('hub', '7', 'impersonation')).code).toBeUndefined();
      expect((await open('hub', '7', 'impersonation')).code).toBe('23505');
    });

    it('DM-46: đặt resolved_at cho sự cố mở rồi mở sự cố mới cùng khóa được', async () => {
      await open('hub', '7', 'impersonation');
      await pool.query('UPDATE alert_incident SET resolved_at = now()');
      expect((await open('hub', '7', 'impersonation')).code).toBeUndefined();
    });

    it('DM-46: khóa khác nhau ở bất kỳ phần nào mở song song được', async () => {
      expect((await open('hub', '7', 'impersonation')).code).toBeUndefined();
      expect((await open('account', '7', 'impersonation')).code).toBeUndefined();
      expect((await open('hub', '8', 'impersonation')).code).toBeUndefined();
      expect((await open('hub', '7', 'calendar')).code).toBeUndefined();
      expect((await open('environment', 'production', 'cpu')).code).toBeUndefined();
      expect((await open('environment', 'production', 'memory')).code).toBeUndefined();
      expect((await pool.query('SELECT count(*)::int AS n FROM alert_incident')).rows).toEqual([{ n: 6 }]);
    });

    it('DM-46: INSERT ... ON CONFLICT DO NOTHING của RZ-87 chỉ có một lời gọi thành công cho một sự cố mở', async () => {
      const insert = `INSERT INTO alert_incident (subject_kind, subject, check_name, started_at) VALUES ('hub', '7', 'impersonation', now())
        ON CONFLICT (subject_kind, subject, check_name) WHERE resolved_at IS NULL DO NOTHING`;
      expect((await pool.query(insert)).rowCount).toBe(1);
      expect((await pool.query(insert)).rowCount).toBe(0);
    });
  });

  describe('bảng resource_alert_state (DM-46)', () => {
    it('DM-46: đúng các cột của DM 0.1.2, không cột nào ngoài DM', async () => {
      const rows = await columns('resource_alert_state');
      expect(rows.map((row) => [row.column_name, row.udt_name, row.is_nullable])).toEqual([
        ['metric', 'text', 'NO'],
        ['above_streak', 'int2', 'NO'],
        ['below_streak', 'int2', 'NO'],
        ['last_measured_at', 'timestamptz', 'NO'],
      ]);
    });

    it('DM-46: metric là khóa chính, mỗi chỉ số một dòng (23505, resource_alert_state_pkey)', async () => {
      const pk = await pool.query(
        `SELECT a.attname FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
          WHERE c.contype = 'p' AND c.conrelid = 'resource_alert_state'::regclass`,
      );
      expect(pk.rows).toEqual([{ attname: 'metric' }]);
      expect((await failure(INSERT_STATE, ['cpu'])).code).toBeUndefined();
      expect(await failure(INSERT_STATE, ['cpu'])).toEqual({ code: '23505', constraint: 'resource_alert_state_pkey' });
      expect((await failure(INSERT_STATE, ['memory'])).code).toBeUndefined();
    });

    it.each([['disk'], ['CPU'], ['']])(
      'DM-46: metric "%s" ngoài cpu và memory bị từ chối (23514, resource_alert_state_metric_check)',
      async (metric) => {
        expect(await failure(INSERT_STATE, [metric])).toEqual({
          code: '23514',
          constraint: 'resource_alert_state_metric_check',
        });
      },
    );

    it('DM-46: above_streak và below_streak là smallint bắt buộc, mặc định 0', async () => {
      for (const name of ['above_streak', 'below_streak']) {
        const col = await column('resource_alert_state', name);
        expect([col.udt_name, col.is_nullable, col.column_default]).toEqual(['int2', 'NO', '0']);
      }
      expect((await failure(INSERT_STATE, ['cpu'])).code).toBeUndefined();
      const row = await pool.query('SELECT above_streak, below_streak FROM resource_alert_state');
      expect(row.rows).toEqual([{ above_streak: 0, below_streak: 0 }]);
      expect((await failure('UPDATE resource_alert_state SET above_streak = NULL')).code).toBe('23502');
      expect((await failure('UPDATE resource_alert_state SET below_streak = NULL')).code).toBe('23502');
    });

    it('DM-46: above_streak và below_streak là smallint thật: 32767 cộng 1 bị 22003, nên máy đếm của RZ-100 phải cạp ở 5', async () => {
      expect((await failure(INSERT_STATE, ['cpu'])).code).toBeUndefined();
      for (const name of ['above_streak', 'below_streak']) {
        expect((await failure(`UPDATE resource_alert_state SET ${name} = 32767`)).code).toBeUndefined();
        expect((await failure(`UPDATE resource_alert_state SET ${name} = ${name} + 1`)).code).toBe('22003');
        // Cạp ở 5 thì không bao giờ chạm giới hạn.
        expect((await failure(`UPDATE resource_alert_state SET ${name} = LEAST(${name} + 1, 5)`)).code).toBeUndefined();
        expect((await pool.query(`SELECT ${name} AS n FROM resource_alert_state`)).rows).toEqual([{ n: 5 }]);
      }
    });

    it('DM-46: last_measured_at bắt buộc và không mặc định (dòng chỉ sinh ra khi có lần đo đầu tiên), thiếu bị từ chối (23502)', async () => {
      const col = await column('resource_alert_state', 'last_measured_at');
      expect([col.udt_name, col.is_nullable, col.column_default]).toEqual(['timestamptz', 'NO', null]);
      expect((await failure("INSERT INTO resource_alert_state (metric) VALUES ('cpu')")).code).toBe('23502');
    });
  });
});
