import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

// PLAN-3/TK-59, DSN-1/DM-48: conversion.calendar_files_not_copied (true khi job chạy với NO_CALENDAR_FILE_COPY, SPEC-2/R-18).
describe('migration 0050 conversion.calendar_files_not_copied (DSN-1/DM-48)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0050-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0044_admin_job.sql', '0045_conversion.sql', '0048_conversion_steps.sql', '0050_conversion_calendar_files.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  it('SPEC-2/AC-168 calendar_files_not_copied mặc định false, NOT NULL, ghi được true', async () => {
    const job = (await pool.query<{ id: string }>("INSERT INTO admin_job (kind) VALUES ('convert') RETURNING id")).rows[0]!.id;
    await pool.query("INSERT INTO conversion (job_id, employee_address) VALUES ($1, 'em.vo@example.invalid')", [job]);
    expect((await pool.query('SELECT calendar_files_not_copied FROM conversion WHERE job_id = $1', [job])).rows[0]).toEqual({ calendar_files_not_copied: false });
    await pool.query('UPDATE conversion SET calendar_files_not_copied = true WHERE job_id = $1', [job]);
    await expect(pool.query('UPDATE conversion SET calendar_files_not_copied = NULL WHERE job_id = $1', [job])).rejects.toMatchObject({ code: '23502' });
  });
});
