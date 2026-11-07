import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { withTransaction } from '../../src/db/transaction';
import { replaceRestoredTables } from '../../src/ops-cli/restore/table-replacer';
import { RESTORED_TABLES } from '../../src/ops-cli/restore/restore-tables';
import { StagedFileCleanerImpl } from '../../src/temp-files/staged-file.cleaner';
import { TempFileStore } from '../../src/temp-files/temp-file-store';
import { seedAccount, seedHub } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-5/TK-13, DSN-1/RZ-83 mục 3: hai DB Postgres thật (Testcontainers): `backup` là DB đã khôi phục, `live` là DB đang chạy.
describe('bộ thay bảng khi khôi phục (DSN-1/RZ-83, DSN-1/DM-42)', () => {
  let backupDb: TestDatabase;
  let liveDb: TestDatabase;
  let backup: Pool;
  let live: Pool;
  let tempDir: string;

  beforeAll(async () => {
    [backupDb, liveDb] = await Promise.all([createTestDatabase(), createTestDatabase()]);
    backup = new Pool({ connectionString: backupDb.connectionUri });
    live = new Pool({ connectionString: liveDb.connectionUri });
    for (const pool of [backup, live]) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailalias_api') THEN CREATE ROLE mailalias_api NOLOGIN; END IF; END $$`);
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailalias_audit_cleanup') THEN CREATE ROLE mailalias_audit_cleanup NOLOGIN; END IF; END $$`);
      await runMigrations(pool, { dir: MIGRATIONS_DIR });
    }
    tempDir = mkdtempSync(join(tmpdir(), 'restore-'));
  }, 240_000);
  afterAll(async () => {
    await backup?.end();
    await live?.end();
    await backupDb?.drop();
    await liveDb?.drop();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('DSN-1/RZ-83: danh sách bảng khôi phục đúng 15 bảng của mục 3', () => {
    expect([...RESTORED_TABLES.map((table) => table.name)].sort()).toEqual(
      ['account', 'hub', 'provisioning_step', 'cleanup_leftover', 'password_reset_notice', 'announcement', 'announcement_failure', 'reconciliation_run', 'reconciliation_item', 'alias_message_state', 'message_index', 'message_ownership', 'import_run', 'import_run_item', 'import_run_error'].sort(),
    );
  });

  it('DSN-1/RZ-83: dòng mới hơn điểm khôi phục biến mất, dòng cũ về giá trị cũ, security_history của tài khoản còn trong bản sao lưu không mất', async () => {
    // Điểm khôi phục: hub H và tài khoản A (tên "Ten Cu"), một dòng message_index, một import_run có item và error.
    const hubId = await seedHub(backup);
    const { account: old } = await seedAccount(backup, { displayName: 'Ten Cu', hubId });
    await backup.query("INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, 'm-cu', 't1', 1)", [hubId]);
    // Sao chép sang DB đang chạy như trạng thái ở điểm khôi phục, rồi thay đổi sau điểm đó.
    const copy = async (table: string): Promise<void> => {
      const { rows } = await backup.query(`SELECT * FROM ${table}`);
      for (const row of rows) {
        const names = Object.keys(row);
        await live.query(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
      }
    };
    for (const table of ['hub', 'account', 'message_index']) await copy(table);

    await live.query("UPDATE account SET display_name = 'Ten Moi' WHERE id = $1", [old.id]);
    await live.query("INSERT INTO security_history (account_id, kind, actor, source_ip) VALUES ($1, 'login', 'self', '10.0.0.1')", [old.id]);
    await live.query("INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, 'm-moi', 't2', 2)", [hubId]);
    // Tài khoản tạo sau điểm khôi phục, có tệp tạm (khóa ngoại RESTRICT) và lịch sử bảo mật riêng.
    const { account: fresh } = await seedAccount(live, { hubId });
    const diskPath = join(tempDir, 'tep-tam');
    writeFileSync(diskPath, 'x');
    await live.query("INSERT INTO staged_file (alias_id, original_name, size, content_type, disk_path, draft_id) VALUES ($1, 'a.txt', 1, 'text/plain', $2, 'd1')", [fresh.id, diskPath]);
    await live.query("INSERT INTO security_history (account_id, kind, actor, source_ip) VALUES ($1, 'login', 'self', '10.0.0.2')", [fresh.id]);
    await live.query("INSERT INTO message_ownership (alias_id, gmail_message_id, source) VALUES ($1, 'm-moi', 'same_hub_send')", [fresh.id]);

    const cleaner = new StagedFileCleanerImpl(new TempFileStore(tempDir));
    await withTransaction(live, (tx) => replaceRestoredTables(backup, tx, cleaner));

    const accounts = await live.query<{ id: string; display_name: string }>('SELECT id, display_name FROM account ORDER BY id');
    expect(accounts.rows).toEqual([{ id: old.id, display_name: 'Ten Cu' }]);
    const index = await live.query<{ id: string }>('SELECT id FROM message_index ORDER BY id');
    expect(index.rows.map((row) => row.id)).toEqual(['m-cu']);
    expect((await live.query('SELECT 1 FROM message_ownership')).rowCount).toBe(0);
    expect((await live.query('SELECT 1 FROM staged_file')).rowCount).toBe(0);
    expect(existsSync(diskPath)).toBe(false);
    const history = await live.query<{ account_id: string }>('SELECT account_id FROM security_history');
    expect(history.rows).toEqual([{ account_id: old.id }]);
  });
});
