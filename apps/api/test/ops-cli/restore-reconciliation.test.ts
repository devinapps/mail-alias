import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditService } from '../../src/audit/audit.service';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import type { DirectoryClient } from '../../src/google/directory.client';
import { RestoreService } from '../../src/ops-cli/restore/restore.service';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { ReconciliationService } from '../../src/provisioning/reconciliation.service';
import { StagedFileCleanerImpl } from '../../src/temp-files/staged-file.cleaner';
import { TempFileStore } from '../../src/temp-files/temp-file-store';
import { seedAccount, seedHub } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-5/TK-21, SPEC-4/F-03 bước 3, DSN-1/RZ-83: sau RestoreService.apply, báo cáo đối soát hub (SPEC-2/R-14) với Google giả.
describe('Đối soát sau khôi phục (SPEC-4/F-03, DSN-1/RZ-83)', () => {
  let backupDb: TestDatabase;
  let liveDb: TestDatabase;
  let backup: Pool;
  let live: Pool;
  let tempDir: string;

  beforeEach(async () => {
    [backupDb, liveDb] = await Promise.all([createTestDatabase(), createTestDatabase()]);
    backup = new Pool({ connectionString: backupDb.connectionUri });
    live = new Pool({ connectionString: liveDb.connectionUri });
    for (const pool of [backup, live]) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailalias_api') THEN CREATE ROLE mailalias_api NOLOGIN; END IF; END $$`);
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailalias_audit_cleanup') THEN CREATE ROLE mailalias_audit_cleanup NOLOGIN; END IF; END $$`);
      await runMigrations(pool, { dir: MIGRATIONS_DIR });
    }
    tempDir = mkdtempSync(join(tmpdir(), 'restore-recon-'));
  }, 240_000);
  afterEach(async () => {
    await backup?.end();
    await live?.end();
    await backupDb?.drop();
    await liveDb?.drop();
    rmSync(tempDir, { recursive: true, force: true });
  });

  const copy = async (table: string): Promise<void> => {
    const { rows } = await backup.query(`SELECT * FROM ${table}`);
    for (const row of rows) {
      const names = Object.keys(row);
      await live.query(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
    }
  };

  it('SPEC-4/AC-94: khôi phục bản 02:00, alias X tạo trên Google lúc 10:00 được liệt kê là chênh lệch giữa Google và app', async () => {
    // Bản 02:00: hub với alias a@ (stored_load 1).
    const hubId = await seedHub(backup, { stored_load: 1 });
    const { account: a } = await seedAccount(backup, { hubId });
    for (const table of ['hub', 'account']) await copy(table);
    const hubAddress = (await live.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    // 10:00: alias X được tạo trên Google và trong app đang chạy.
    const { account: x } = await seedAccount(live, { hubId });
    await live.query('UPDATE hub SET stored_load = 2 WHERE id = $1', [hubId]);
    const google: Pick<DirectoryClient, 'listGroups' | 'listUserAliases'> = {
      listGroups: async (_flow, { userKey }) => (userKey === hubAddress ? [{ email: a.address }, { email: x.address }] : []),
      listUserAliases: async () => [],
    } as Pick<DirectoryClient, 'listGroups' | 'listUserAliases'>;

    await new RestoreService(live, new AuditService(live), new StagedFileCleanerImpl(new TempFileStore(tempDir))).apply(backup, {
      actor: 'operator',
      restorePoint: '2026-11-07T02:00:00Z',
    });
    const reconciliation = new ReconciliationService(live, new HubRepository(live), new HubLoadReader(google));
    await reconciliation.run('manual');
    const report = await reconciliation.latest();

    const hub = report.hubs.find((entry) => entry.hub_id === hubId)!;
    const googleOnly = hub.items.filter((item) => item.kind === 'google_only');
    expect(googleOnly.map((item) => item.address)).toEqual([x.address]);
    expect(googleOnly[0]).toMatchObject({ google_value: x.address, app_value: null });
    expect(hub.items.some((item) => item.address === a.address)).toBe(false);
  });
});
