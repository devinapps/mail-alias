import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

// PLAN-5/TK-17, DSN-1/RZ-99: số phiên bản SSM của công tắc là khóa chính, mỗi phiên bản chỉ một dòng (nên chỉ một audit).
describe('migration 0051 invite_proof_switch_version (DSN-1/RZ-99)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'migration-0051-'));
    copyFileSync(join(MIGRATIONS_DIR, '0051_invite_proof_switch_version.sql'), join(dir, '0051_invite_proof_switch_version.sql'));
    await runMigrations(pool, { dir });
  }, 300_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  });

  it('số phiên bản là khóa chính: ghi lại cùng phiên bản bị từ chối, phiên bản phải dương', async () => {
    await pool.query('INSERT INTO invite_proof_switch_version (version) VALUES (3)');
    await expect(pool.query('INSERT INTO invite_proof_switch_version (version) VALUES (3)')).rejects.toMatchObject({ code: '23505' });
    await expect(pool.query('INSERT INTO invite_proof_switch_version (version) VALUES (0)')).rejects.toMatchObject({ code: '23514' });
    const row = (await pool.query<{ version: string; recorded_at: Date }>('SELECT version, recorded_at FROM invite_proof_switch_version')).rows[0]!;
    expect(row.version).toBe('3');
    expect(row.recorded_at).toBeInstanceOf(Date);
  });
});
