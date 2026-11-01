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
import { createPool } from '../../src/db/pool';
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
    repository = new AuditCleanupRepository(cleanupPool, pool);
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

  it('DSN-1/RZ-19 múi giờ quyết định mốc (so giờ treo tường): bản ghi 15:00 giờ New York ngày 08/03/2025 (trước khi bắt đầu DST), một năm sau là 15:00 EDT ngày 08/03/2026 = 19:00 UTC, trong khi theo UTC là 20:00 UTC', async () => {
    const label = tag();
    await insert(label, '2025-03-08T20:00:00Z');
    await repository.deleteExpired(new Date('2026-03-08T19:30:00Z'), 'UTC');
    expect(await exists(label, '2025-03-08T20:00:00Z')).toBe(true);
    await repository.deleteExpired(new Date('2026-03-08T19:30:00Z'), 'America/New_York');
    expect(await exists(label, '2025-03-08T20:00:00Z')).toBe(false);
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

  describe('PLAN-5/TK-10 mốc một năm theo giờ công ty, announcement, role api', () => {
    const at = (iso: string) => new Date(iso);
    const runJob = async (now: Date) => {
      const job = new AuditCleanupJob(repository, { now: () => now }, harness.app.get(CONFIG, { strict: false }));
      await job.run({ job: job.name, scheduledFor: new Date(), logger: createLogger() });
    };

    it('SPEC-4/AC-69 bản ghi 10:00:00 ngày 27/10/2026: còn lúc 09:59:59 và mất lúc 10:00:00 ngày 27/10/2027', async () => {
      const label = tag();
      await insert(label, '2026-10-27T03:00:00Z');
      await repository.deleteExpired(at('2027-10-27T02:59:59Z'), TZ);
      expect(await exists(label, '2026-10-27T03:00:00Z')).toBe(true);
      await repository.deleteExpired(at('2027-10-27T03:00:00Z'), TZ);
      expect(await exists(label, '2026-10-27T03:00:00Z')).toBe(false);
    });

    it('SPEC-4/AC-86 bản ghi 10:00:00 ngày 29/02/2028: còn lúc 09:59:59 và mất lúc 10:00:00 ngày 28/02/2029', async () => {
      const label = tag();
      await insert(label, '2028-02-29T03:00:00Z');
      await repository.deleteExpired(at('2029-02-28T02:59:59Z'), TZ);
      expect(await exists(label, '2028-02-29T03:00:00Z')).toBe(true);
      await repository.deleteExpired(at('2029-02-28T03:00:00Z'), TZ);
      expect(await exists(label, '2028-02-29T03:00:00Z')).toBe(false);
    });

    it('SPEC-4/AC-54 bản ghi 10:00 ngày 01/03/2027 vẫn còn ở lượt 10:00 ngày 29/02/2028', async () => {
      const label = tag();
      await insert(label, '2027-03-01T03:00:00Z');
      await repository.deleteExpired(at('2028-02-29T03:00:00Z'), TZ);
      expect(await exists(label, '2027-03-01T03:00:00Z')).toBe(true);
    });

    it('SPEC-4/AC-104 bản ghi 10:00:00 ngày 27/10/2026 không còn lúc 10:00:01 ngày 28/10/2027 (qua job)', async () => {
      const label = tag();
      await insert(label, '2026-10-27T03:00:00Z');
      const job = new AuditCleanupJob(repository, { now: () => at('2027-10-28T03:00:01Z') }, harness.app.get(CONFIG, { strict: false }));
      await job.run({ job: job.name, scheduledFor: new Date(), logger: createLogger() });
      expect(await exists(label, '2026-10-27T03:00:00Z')).toBe(false);
    });

    const insertAnnouncement = async (createdAt: string) => {
      const hubId = await seedHub(pool);
      const { account } = await seedAccount(pool, { hubId });
      const id = (await pool.query("INSERT INTO announcement (subject, body, recipient_count, created_at) VALUES ('s', 'b', 1, $1) RETURNING id", [createdAt])).rows[0].id as string;
      await pool.query("INSERT INTO announcement_failure (announcement_id, account_id, error_text) VALUES ($1, $2, 'loi')", [id, account.id]);
      return id;
    };
    const announcementRows = async (id: string) => ({
      announcement: (await pool.query('SELECT 1 FROM announcement WHERE id = $1', [id])).rowCount,
      failure: (await pool.query('SELECT 1 FROM announcement_failure WHERE announcement_id = $1', [id])).rowCount,
    });

    it('DSN-1/DM-21 announcement quá một năm theo created_at bị xóa kèm announcement_failure; bản còn hạn giữ nguyên', async () => {
      const old = await insertAnnouncement('2026-10-27T03:00:00Z');
      const fresh = await insertAnnouncement('2026-10-28T03:00:00Z');
      await runJob(at('2027-10-27T02:59:59Z'));
      expect(await announcementRows(old)).toEqual({ announcement: 1, failure: 1 });
      await runJob(at('2027-10-27T03:00:00Z'));
      expect(await announcementRows(old)).toEqual({ announcement: 0, failure: 0 });
      expect(await announcementRows(fresh)).toEqual({ announcement: 1, failure: 1 });
    });

    it('DSN-1/RZ-19 job không chạm security_history khi dọn audit và announcement', async () => {
      const hubId = await seedHub(pool);
      const { account } = await seedAccount(pool, { hubId });
      await pool.query("INSERT INTO security_history (account_id, kind, actor, at, source_ip) VALUES ($1, 'login', $2, '2025-01-01T03:00:00Z', '203.0.113.9')", [account.id, account.address]);
      await insertAnnouncement('2025-01-01T03:00:00Z');
      await runJob(at('2027-01-01T03:00:00Z'));
      expect((await pool.query('SELECT 1 FROM security_history WHERE account_id = $1', [account.id])).rowCount).toBe(1);
    });

    it('DSN-1/RZ-94 role api (mailalias_api) không xóa được audit_entry', async () => {
      await pool.query("ALTER ROLE mailalias_api LOGIN PASSWORD 'api-test'");
      const url = new URL(process.env.DATABASE_URL!);
      url.username = 'mailalias_api';
      url.password = 'api-test';
      const apiPool = createPool(url.toString());
      try {
        await expect(apiPool.query('DELETE FROM audit_entry')).rejects.toThrow(/permission denied/);
      } finally {
        await apiPool.end();
        await pool.query('ALTER ROLE mailalias_api NOLOGIN');
      }
    });
  });
});
