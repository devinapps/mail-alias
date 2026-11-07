import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

// PLAN-3/TK-57, DSN-1/DM-48: cột bước, mốc thời gian, thư đã chấp nhận bỏ và import_run của bảng conversion.
// Chỉ áp 0001 (hub, account), 0006 (import_run), 0044 (admin_job), 0045 (conversion) và 0048.
describe('migration 0048 conversion steps (DSN-1/DM-48)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0048-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0044_admin_job.sql', '0045_conversion.sql', '0048_conversion_steps.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  const insertJob = async (): Promise<string> => (await pool.query<{ id: string }>("INSERT INTO admin_job (kind) VALUES ('convert') RETURNING id")).rows[0]!.id;

  it('DSN-1/DM-48 cột mới mặc định NULL, accepted_message_ids mặc định rỗng; step chỉ nhận tên bước của RZ-39', async () => {
    const job = await insertJob();
    await pool.query("INSERT INTO conversion (job_id, employee_address) VALUES ($1, 'em.vo@example.invalid')", [job]);
    const row = (
      await pool.query('SELECT step, step_at, renamed_at, wait_started_at, hub_holds_at, accepted_message_ids, step_error, import_run_id FROM conversion WHERE job_id = $1', [job])
    ).rows[0];
    expect(row).toEqual({ step: null, step_at: null, renamed_at: null, wait_started_at: null, hub_holds_at: null, accepted_message_ids: [], step_error: null, import_run_id: null });

    for (const step of ['reserved', 'copied', 'probe1', 'renamed', 'probe2', 'released', 'attached', 'probe3', 'caught_up']) {
      await pool.query('UPDATE conversion SET step = $2 WHERE job_id = $1', [job, step]);
    }
    await expect(pool.query("UPDATE conversion SET step = 'other' WHERE job_id = $1", [job])).rejects.toMatchObject({ code: '23514' });
    await expect(pool.query('UPDATE conversion SET accepted_message_ids = NULL WHERE job_id = $1', [job])).rejects.toMatchObject({ code: '23502' });
  });

  it('DSN-1/DM-48 import_run_id trỏ import_run, xóa import_run đặt NULL', async () => {
    const job = await insertJob();
    const run = (
      await pool.query<{ id: string }>(
        "INSERT INTO import_run (kind, source, dry_run, status) VALUES ((enum_range(NULL::import_run_kind))[1], 'em.vo@example.invalid', false, 'done') RETURNING id",
      )
    ).rows[0]!.id;
    await pool.query("INSERT INTO conversion (job_id, employee_address, import_run_id) VALUES ($1, 'em.vo@example.invalid', $2)", [job, run]);
    await pool.query('DELETE FROM import_run WHERE id = $1', [run]);
    expect((await pool.query('SELECT import_run_id FROM conversion WHERE job_id = $1', [job])).rows[0]).toEqual({ import_run_id: null });
  });
});
