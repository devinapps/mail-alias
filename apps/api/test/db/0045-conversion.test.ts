import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const address = (local: string): string => `${local}@example.invalid`;

// PLAN-3/TK-45, DSN-1/DM-48: bảng conversion (một dòng mỗi job chuyển đổi) và kind 'convert' của admin_job.
// Chỉ áp 0001 (hub, account), 0044 (admin_job) và 0045.
describe('migration 0045 conversion (DSN-1/DM-48)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0045-'));
    for (const file of ['0001_hub_account.sql', '0044_admin_job.sql', '0045_conversion.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  const insertAccount = async (): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        "INSERT INTO account (address, display_name, role, state, password_hash, password_version) VALUES ($1, 'Ten Hien Thi', 'alias', 'setup_incomplete', 'x', 1) RETURNING id",
        [address(`a${Math.random().toString(36).slice(2)}`)],
      )
    ).rows[0]!.id;
  const insertJob = async (): Promise<string> => (await pool.query<{ id: string }>("INSERT INTO admin_job (kind) VALUES ('convert') RETURNING id")).rows[0]!.id;

  it('DSN-1/DM-48 admin_job_kind có giá trị convert', async () => {
    const { rows } = await pool.query<{ enumlabel: string }>("SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'admin_job_kind'");
    expect(rows.map((row) => row.enumlabel)).toContain('convert');
  });

  it('DSN-1/DM-48 một dòng mỗi job, mặc định hub_holds/copy_verified false; xóa job xóa dòng, xóa account đặt account_id NULL', async () => {
    const job = await insertJob();
    const account = await insertAccount();
    await pool.query('INSERT INTO conversion (job_id, employee_address, account_id) VALUES ($1, $2, $3)', [job, address('em.vo'), account]);
    const row = (await pool.query('SELECT employee_address, renamed_address, account_id, hub_holds, copy_verified, deleted_at FROM conversion WHERE job_id = $1', [job])).rows[0];
    expect(row).toEqual({ employee_address: address('em.vo'), renamed_address: null, account_id: account, hub_holds: false, copy_verified: false, deleted_at: null });
    await expect(pool.query('INSERT INTO conversion (job_id, employee_address) VALUES ($1, $2)', [job, address('x')])).rejects.toMatchObject({ code: '23505' });

    await pool.query('DELETE FROM account WHERE id = $1', [account]);
    expect((await pool.query('SELECT account_id FROM conversion WHERE job_id = $1', [job])).rows[0]).toEqual({ account_id: null });
    await pool.query('DELETE FROM admin_job WHERE id = $1', [job]);
    expect((await pool.query('SELECT 1 FROM conversion WHERE job_id = $1', [job])).rowCount).toBe(0);
  });
});
