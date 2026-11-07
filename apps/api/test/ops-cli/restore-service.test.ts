import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditService, type AuditEntryInput } from '../../src/audit/audit.service';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import type { Tx } from '../../src/db/transaction';
import { RestoreService } from '../../src/ops-cli/restore/restore.service';
import { StagedFileCleanerImpl } from '../../src/temp-files/staged-file.cleaner';
import { TempFileStore } from '../../src/temp-files/temp-file-store';
import { seedAccount, seedHub } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-5/TK-14, DSN-1/RZ-83, DSN-1/DEC-20: `backup` là DB đã khôi phục (bản 02:00), `live` là DB đang chạy (14:00).
describe('RestoreService.apply (DSN-1/RZ-83, DSN-1/DEC-20)', () => {
  let backupDb: TestDatabase;
  let liveDb: TestDatabase;
  let backup: Pool;
  let live: Pool;
  let tempDir: string;

  // Mỗi test một cặp DB mới: audit_entry và security_history chặn DELETE và TRUNCATE nên không dọn được giữa các test.
  beforeEach(async () => {
    [backupDb, liveDb] = await Promise.all([createTestDatabase(), createTestDatabase()]);
    backup = new Pool({ connectionString: backupDb.connectionUri });
    live = new Pool({ connectionString: liveDb.connectionUri });
    for (const pool of [backup, live]) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailalias_api') THEN CREATE ROLE mailalias_api NOLOGIN; END IF; END $$`);
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mailalias_audit_cleanup') THEN CREATE ROLE mailalias_audit_cleanup NOLOGIN; END IF; END $$`);
      await runMigrations(pool, { dir: MIGRATIONS_DIR });
    }
    tempDir = mkdtempSync(join(tmpdir(), 'restore-svc-'));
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
  const openSession = (accountId: string) =>
    live.query("INSERT INTO session (token_hash, account_id, expires_at) VALUES ($1, $2, now() + interval '1 day')", [randomBytes(32), accountId]);
  const cleaner = () => new StagedFileCleanerImpl(new TempFileStore(tempDir));
  const RESTORE = { actor: 'operator', restorePoint: '2026-11-07T02:00:00Z' };

  // Bản 02:00: hub, a@ và b@ (admin). Đến 10:00 trên DB đang chạy: a@ đổi mật khẩu, b@ mất vai trò admin, 3 phiên,
  // một audit và một mục lịch sử bảo mật của a@, v2 live; cộng một tài khoản tạo sau điểm khôi phục có lịch sử riêng.
  async function scenario() {
    const hubId = await seedHub(backup);
    const { account: a } = await seedAccount(backup, { hubId });
    const { account: b } = await seedAccount(backup, { hubId, role: 'admin' });
    for (const table of ['hub', 'account']) await copy(table);
    await live.query("UPDATE account SET password_hash = 'hash-moi', password_version = password_version + 1 WHERE id = $1", [a.id]);
    await live.query("UPDATE account SET role = 'alias' WHERE id = $1", [b.id]);
    await openSession(a.id);
    await openSession(a.id);
    await openSession(b.id);
    await live.query("INSERT INTO audit_entry (actor, target, action, result) VALUES ('admin', $1, 'role_changed', 'success')", [b.address]);
    await live.query("INSERT INTO security_history (account_id, kind, actor, source_ip) VALUES ($1, 'login', 'self', '10.0.0.1')", [a.id]);
    await live.query("INSERT INTO release (version_id, digest, state, run_id) VALUES ('v2', 'sha256:2', 'live', 'r2')");
    const { account: fresh } = await seedAccount(live, { hubId });
    await live.query("INSERT INTO security_history (account_id, kind, actor, source_ip) VALUES ($1, 'login', 'self', '10.0.0.2')", [fresh.id]);
    return { a, b, fresh };
  }

  it('SPEC-4/AC-151: cả 3 phiên mất, mật khẩu và vai trò về 02:00, audit và lịch sử bảo mật còn, v2 vẫn live, đúng một audit mới, tài khoản mới bị xóa kèm lịch sử riêng', async () => {
    const { a, b } = await scenario();
    const hashAt0200 = (await backup.query<{ password_hash: string }>('SELECT password_hash FROM account WHERE id = $1', [a.id])).rows[0]!.password_hash;

    await new RestoreService(live, new AuditService(live), cleaner()).apply(backup, RESTORE);

    expect((await live.query('SELECT 1 FROM session')).rowCount).toBe(0);
    const accounts = await live.query<{ id: string; password_hash: string; role: string }>('SELECT id, password_hash, role FROM account');
    expect(accounts.rows.map((row) => row.id).sort()).toEqual([a.id, b.id].sort());
    expect(accounts.rows.find((row) => row.id === a.id)!.password_hash).toBe(hashAt0200);
    expect(accounts.rows.find((row) => row.id === b.id)!.role).toBe('admin');
    const history = await live.query<{ account_id: string }>('SELECT account_id FROM security_history');
    expect(history.rows).toEqual([{ account_id: a.id }]);
    const release = await live.query<{ version_id: string; state: string }>('SELECT version_id, state FROM release');
    expect(release.rows).toEqual([{ version_id: 'v2', state: 'live' }]);
    const audit = await live.query<{ action: string }>('SELECT action FROM audit_entry ORDER BY at, id');
    expect(audit.rows.map((row) => row.action)).toEqual(['role_changed', 'backup_restored']);
  });

  it('SPEC-4/AC-122: audit lúc 10:00 còn, đúng một audit mới cho lần khôi phục lúc 14:00', async () => {
    await scenario();
    await new RestoreService(live, new AuditService(live), cleaner()).apply(backup, RESTORE);
    const audit = await live.query<{ action: string; actor: string; result: string }>('SELECT action, actor, result FROM audit_entry');
    expect(audit.rows.filter((row) => row.action === 'role_changed')).toHaveLength(1);
    expect(audit.rows.filter((row) => row.action === 'backup_restored')).toEqual([{ action: 'backup_restored', actor: 'operator', result: 'success' }]);
  });

  it('DSN-1/RZ-83: lỗi giữa chừng thì rollback, DB đang chạy không đổi', async () => {
    const { a, fresh } = await scenario();
    const failing = new (class extends AuditService {
      override async append(_entry: AuditEntryInput, _tx?: Tx): Promise<void> {
        throw new Error('ghi audit lỗi');
      }
    })(live);

    await expect(new RestoreService(live, failing, cleaner()).apply(backup, RESTORE)).rejects.toThrow('ghi audit lỗi');

    expect((await live.query('SELECT 1 FROM session')).rowCount).toBe(3);
    const hash = await live.query<{ password_hash: string }>('SELECT password_hash FROM account WHERE id = $1', [a.id]);
    expect(hash.rows[0]!.password_hash).toBe('hash-moi');
    expect((await live.query('SELECT 1 FROM account WHERE id = $1', [fresh.id])).rowCount).toBe(1);
    expect((await live.query("SELECT 1 FROM audit_entry WHERE action = 'backup_restored'")).rowCount).toBe(0);
  });
});
