import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

// Dựng địa chỉ lúc chạy, không viết literal địa chỉ (SPEC-4/AC-95).
const address = (local: string): string => `${local}@example.invalid`;

// PLAN-3/TK-39: kết quả job hàng loạt (DSN-1/API-48: kind, status, items[account_id, result, error, downtime_ms, uncopied[]]).
// Chỉ áp 0001 (hub, account) và 0044 để test không phụ thuộc migration khác.
describe('migration 0044 admin_job (DSN-1/API-48)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0044-'));
    for (const file of ['0001_hub_account.sql', '0044_admin_job.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  const enumLabels = async (type: string): Promise<string[]> =>
    (await pool.query<{ enumlabel: string }>('SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = $1 ORDER BY e.enumsortorder', [type])).rows.map((row) => row.enumlabel);

  const insertAccount = async (): Promise<string> =>
    (
      await pool.query<{ id: string }>(
        "INSERT INTO account (address, display_name, role, state, password_hash, password_version) VALUES ($1, 'Ten Hien Thi', 'alias', 'enabled', 'x', 1) RETURNING id",
        [address(`a${Math.random().toString(36).slice(2)}`)],
      )
    ).rows[0]!.id;
  const insertHub = async (): Promise<string> =>
    (await pool.query<{ id: string }>("INSERT INTO hub (address, state) VALUES ($1, 'enabled') RETURNING id", [address(`h${Math.random().toString(36).slice(2)}`)])).rows[0]!.id;

  it('PLAN-3/TK-39 kiểu enum của job và kết quả từng mục', async () => {
    expect(await enumLabels('admin_job_kind')).toEqual(['move']);
    expect(await enumLabels('admin_job_status')).toEqual(['running', 'done']);
    expect(await enumLabels('admin_job_item_result')).toEqual(['pending', 'done', 'error']);
  });

  it('PLAN-3/TK-39 một job có các mục theo thứ tự, mặc định pending, uncopied rỗng; xóa account xóa mục của nó', async () => {
    const hub = await insertHub();
    const account = await insertAccount();
    const job = (await pool.query<{ id: string; status: string }>("INSERT INTO admin_job (kind, target_hub_id) VALUES ('move', $1) RETURNING id, status", [hub])).rows[0]!;
    expect(job.status).toBe('running');
    await pool.query('INSERT INTO admin_job_item (job_id, position, account_id) VALUES ($1, 0, $2)', [job.id, account]);
    const item = (await pool.query('SELECT result, error, downtime_ms, uncopied FROM admin_job_item WHERE job_id = $1', [job.id])).rows[0];
    expect(item).toEqual({ result: 'pending', error: null, downtime_ms: null, uncopied: [] });

    await expect(pool.query('INSERT INTO admin_job_item (job_id, position, account_id) VALUES ($1, 1, $2)', [job.id, account])).rejects.toMatchObject({ code: '23505' });
    await pool.query('DELETE FROM account WHERE id = $1', [account]);
    expect((await pool.query('SELECT 1 FROM admin_job_item WHERE job_id = $1', [job.id])).rowCount).toBe(0);
  });
});
