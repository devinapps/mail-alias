import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditCleanupJob } from '../../src/audit/audit-cleanup.job';
import { AuditCleanupRepository } from '../../src/audit/audit-cleanup.repository';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { CONFIG } from '../../src/common/config/config.module';
import { createLogger } from '../../src/common/logging/logger';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { createCleanupPool } from '../support/cleanup-pool';

vi.setConfig({ testTimeout: 120_000 });

const TZ = 'Asia/Ho_Chi_Minh';

describe('job dọn audit đủ một năm (SPEC-1/R-19, DSN-1/RZ-19, SPEC-4/T-10)', () => {
  let harness: Harness;
  let pool: Pool;
  let cleanupPool: Pool;
  let repository: AuditCleanupRepository;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    const cleanup = await createCleanupPool(pool);
    cleanupPool = cleanup.pool;
    repository = new AuditCleanupRepository(cleanupPool);
  }, 240_000);
  afterAll(async () => {
    await cleanupPool?.end();
    await harness?.close();
  });
  beforeEach(async () => {
    // Bảng chỉ thêm: không xóa được bằng DELETE thường của api, nhưng chủ bảng dùng TRUNCATE bị trigger chặn; dùng nhãn riêng cho mỗi test.
  });

  const tag = () => `t-${Math.random().toString(36).slice(2)}@example.invalid`;
  const insert = (label: string, at: string) => pool.query("INSERT INTO audit_entry (actor, target, at, action, result) VALUES ($1, $1, $2, 'login', 'success')", [label, at]);
  const exists = async (label: string, at: string) => (await pool.query('SELECT 1 FROM audit_entry WHERE actor = $1 AND at = $2', [label, at])).rowCount === 1;

  it('SPEC-1/AC-42 bản ghi 10:00:00 ngày 27/10/2025 (giờ Việt Nam): lúc 09:59:59 ngày 27/10/2026 cả hai còn, lúc 10:00:00 bản 27/10/2025 bị xóa, bản 28/10/2025 còn', async () => {
    const label = tag();
    await insert(label, '2025-10-27T03:00:00Z');
    await insert(label, '2025-10-28T03:00:00Z');
    await repository.deleteExpired(new Date('2026-10-27T02:59:59Z'), TZ);
    expect(await exists(label, '2025-10-27T03:00:00Z')).toBe(true);
    expect(await exists(label, '2025-10-28T03:00:00Z')).toBe(true);
    await repository.deleteExpired(new Date('2026-10-27T03:00:00Z'), TZ);
    expect(await exists(label, '2025-10-27T03:00:00Z')).toBe(false);
    expect(await exists(label, '2025-10-28T03:00:00Z')).toBe(true);
  });

  it('SPEC-1/AC-92 bản ghi lúc 10:00:00 ngày 29/02/2028: còn lúc 10:00:00 ngày 27/02/2029 và 09:59:59 ngày 28/02/2029, bị xóa lúc 10:00:00 ngày 28/02/2029 (cùng giờ)', async () => {
    const label = tag();
    await insert(label, '2028-02-29T03:00:00Z');
    await repository.deleteExpired(new Date('2029-02-27T03:00:00Z'), TZ);
    expect(await exists(label, '2028-02-29T03:00:00Z')).toBe(true);
    await repository.deleteExpired(new Date('2029-02-28T02:59:59Z'), TZ);
    expect(await exists(label, '2028-02-29T03:00:00Z')).toBe(true);
    await repository.deleteExpired(new Date('2029-02-28T03:00:00Z'), TZ);
    expect(await exists(label, '2028-02-29T03:00:00Z')).toBe(false);
  });

  it('SPEC-1/AC-84 audit đã bị xóa mà lịch sử bảo mật còn; xóa tài khoản thì lịch sử bảo mật mất theo (cascade); job không chạm security_history', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    await pool.query("INSERT INTO security_history (account_id, kind, actor, at, source_ip) VALUES ($1, 'login', $2, '2025-10-27T03:00:00Z', '203.0.113.9')", [account.id, account.address]);
    await insert(account.address, '2025-10-27T03:00:00Z');
    await repository.deleteExpired(new Date('2026-10-28T03:00:00Z'), TZ);
    expect(await exists(account.address, '2025-10-27T03:00:00Z')).toBe(false);
    expect((await pool.query('SELECT 1 FROM security_history WHERE account_id = $1', [account.id])).rowCount).toBe(1);
    await pool.query('DELETE FROM account WHERE id = $1', [account.id]);
    expect((await pool.query('SELECT 1 FROM security_history WHERE account_id = $1', [account.id])).rowCount).toBe(0);
    // Role dọn audit không có quyền trên security_history (và không INSERT được vào audit_entry).
    await expect(cleanupPool.query('DELETE FROM security_history')).rejects.toThrow(/permission denied/);
    await expect(cleanupPool.query("INSERT INTO audit_entry (actor, target, action, result) VALUES ('x', 'y', 'a', 'b')")).rejects.toThrow(/permission denied/);
  });

  it('DSN-1/RZ-19 múi giờ công ty quyết định mốc: cùng thời điểm UTC nhưng múi giờ khác nhau cho kết quả khác nhau', async () => {
    const label = tag();
    await insert(label, '2025-10-27T03:00:00Z');
    // Ở múi giờ UTC, một năm sau là 03:00 UTC ngày 27/10/2026: 02:59:59Z còn, 03:00:00Z bị xóa; so cả ngày lẫn giờ nên không phụ thuộc nửa đêm.
    await repository.deleteExpired(new Date('2026-10-27T02:59:59Z'), 'UTC');
    expect(await exists(label, '2025-10-27T03:00:00Z')).toBe(true);
    await repository.deleteExpired(new Date('2026-10-27T03:00:00Z'), 'UTC');
    expect(await exists(label, '2025-10-27T03:00:00Z')).toBe(false);
  });

  describe('AuditCleanupJob', () => {
    const clock = () => harness.app.get(SESSION_CLOCK, { strict: false }) as { now(): Date };
    const original = { now: undefined as undefined | (() => Date) };
    beforeEach(() => {
      original.now = clock().now;
    });
    afterEach(() => {
      clock().now = original.now!;
    });

    it('job dùng đồng hồ app và múi giờ cấu hình, lịch ngày 02:30 theo giờ công ty, chạy bù khi lỡ', async () => {
      const label = tag();
      await insert(label, '2025-10-27T03:00:00Z');
      const job = new AuditCleanupJob(repository, { now: () => new Date('2026-10-27T03:00:00Z') }, harness.app.get(CONFIG, { strict: false }));
      expect(job.name).toBe('audit-cleanup');
      expect(job.schedule).toBe('30 2 * * *');
      expect(job.catchUp).toBe(true);
      await job.run({ job: job.name, scheduledFor: new Date(), logger: createLogger() });
      expect(await exists(label, '2025-10-27T03:00:00Z')).toBe(false);
    });
  });
});
