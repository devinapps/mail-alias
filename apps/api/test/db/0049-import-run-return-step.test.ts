import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

// PLAN-4/TK-56, DSN-1/DM-33, DSN-1/RZ-76: bước trở lại hộp thư thật đã tới và thời điểm từng bước trên import_run.
describe('migration 0049 import_run return_step (DSN-1/DM-33)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0049-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0049_import_run_return_step.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  it('SPEC-3/AC-130 return_step mặc định NULL, return_step_at mặc định rỗng; return_step chỉ nhận tên bước của RZ-76', async () => {
    const run = (
      await pool.query<{ id: string }>("INSERT INTO import_run (kind, source, dry_run, status) VALUES ('return_to_mailbox', 'lan@example.invalid', false, 'running') RETURNING id")
    ).rows[0]!.id;
    expect((await pool.query('SELECT return_step, return_step_at FROM import_run WHERE id = $1', [run])).rows[0]).toEqual({ return_step: null, return_step_at: {} });
    for (const step of ['copied', 'alias_removed', 'renamed', 'created', 'caught_up']) await pool.query('UPDATE import_run SET return_step = $2 WHERE id = $1', [run, step]);
    await expect(pool.query("UPDATE import_run SET return_step = 'other' WHERE id = $1", [run])).rejects.toMatchObject({ code: '23514' });
    await expect(pool.query('UPDATE import_run SET return_step_at = NULL WHERE id = $1', [run])).rejects.toMatchObject({ code: '23502' });
  });
});
