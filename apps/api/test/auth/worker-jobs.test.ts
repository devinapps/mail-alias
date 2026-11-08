import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobRegistry } from '../../src/jobs/job-registry';
import { WorkerModule } from '../../src/worker.module';
import { startHarness, type Harness } from '../support/app-harness';
import { createCleanupPool } from '../support/cleanup-pool';

vi.setConfig({ testTimeout: 120_000 });

describe('gốc của worker nạp các module job (SPEC-1/AC-66 ở mức worker, SPEC-1/R-19)', () => {
  let harness: Harness;
  let cleanupUrl: string;

  beforeAll(async () => {
    harness = await startHarness();
    const cleanup = await createCleanupPool(harness.pool);
    cleanupUrl = cleanup.url;
    await cleanup.pool.end();
  }, 240_000);
  afterAll(async () => harness?.close());

  it('SPEC-1/AC-66 JobRegistry của worker chứa session-cleanup, login-throttle-cleanup và audit-cleanup khi có AUDIT_CLEANUP_DATABASE_URL', async () => {
    process.env.AUDIT_CLEANUP_DATABASE_URL = cleanupUrl;
    const context = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    try {
      const names = context.get(JobRegistry, { strict: false }).list().map((job) => job.name).sort();
      expect(names).toEqual(['audit-cleanup', 'delegation-health', 'drive-upload-session-cleanup', 'incident-reminder', 'invite-proof-audit', 'login-throttle-cleanup', 'mail-purge', 'mail-sync', 'reconciliation', 'resource-alert', 'scope-check', 'session-cleanup', 'slot-reservation-sweep', 'temp-file-cleanup']);
    } finally {
      await context.close();
      delete process.env.AUDIT_CLEANUP_DATABASE_URL;
    }
  });

  it('thiếu AUDIT_CLEANUP_DATABASE_URL thì job dọn audit không được đăng ký (không chạy bằng role api), hai job còn lại vẫn có', async () => {
    delete process.env.AUDIT_CLEANUP_DATABASE_URL;
    const context = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    try {
      const names = context.get(JobRegistry, { strict: false }).list().map((job) => job.name).sort();
      expect(names).toEqual(['delegation-health', 'drive-upload-session-cleanup', 'incident-reminder', 'invite-proof-audit', 'login-throttle-cleanup', 'mail-purge', 'mail-sync', 'reconciliation', 'resource-alert', 'scope-check', 'session-cleanup', 'slot-reservation-sweep', 'temp-file-cleanup']);
    } finally {
      await context.close();
    }
  });
});
