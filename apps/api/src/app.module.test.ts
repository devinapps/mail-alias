import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Global, Injectable, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from './app.module';
import { CookieSessionReader } from './auth/session-reader';
import { SESSION_TTL_SECONDS } from './auth/session.service';
import { SESSION_READER } from './common/guards/session.guard';
import { JobRegistry } from './jobs/job-registry';
import { WorkerModule } from './worker.module';
import { SSM_CLIENT } from './mail/mail.module';

// AppModule cần cấu hình và chuỗi kết nối để dựng (ConfigModule, DbModule); pool của pg chỉ nối khi có truy vấn đầu tiên.
const CONFIG = 'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\n  topic: projects/proj-1/topics/gmail-push\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\ncompany:\n  allowed_domains: [example.invalid]\ngoogle:\n  directory_admin: directory-admin@example.invalid\n  probe_mailboxes: [probe@example.invalid]\n  service_account: backend@proj-1.iam.gserviceaccount.com\n  wif_audience: //iam.googleapis.com/projects/123456/locations/global/workloadIdentityPools/test-pool/providers/test-aws\n  aws_region: ap-southeast-1\n';

// PLAN-4/TK-61: không có AWS trong test; client SSM giả trả khóa ký cho mail.signing_key_param.
@Global()
@Module({ providers: [{ provide: SSM_CLIENT, useValue: { getParameter: async () => ({ Parameter: { Value: 'khoa-ky-cua-test' } }) } }], exports: [SSM_CLIENT] })
class FakeSsmModule {}

@Injectable()
class Dependency {}

@Injectable()
class Consumer {
  constructor(readonly dependency: Dependency) {}
}

@Module({ imports: [AppModule, FakeSsmModule], providers: [Dependency, Consumer] })
class ProbeModule {}

@Module({ imports: [AppModule, FakeSsmModule] })
class AppWithSsm {}

describe('khởi động api', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'app-module-'));
    writeFileSync(join(dir, 'config.yaml'), CONFIG);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
    process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1:1/unused';
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('AppModule khởi động được', async () => {
    const context = await NestFactory.createApplicationContext(AppWithSsm, { logger: false });
    await context.close();
  });

  it('SessionGuard toàn cục đọc phiên bằng cookie của app (DSN-1/RZ-05)', async () => {
    const context = await NestFactory.createApplicationContext(AppWithSsm, { logger: false });
    expect(context.get(SESSION_READER, { strict: false })).toBeInstanceOf(CookieSessionReader);
    await context.close();
  });

  it('SPEC-1/R-05: AppModule lấy SESSION_TTL từ cấu hình (mặc định 24h = 86400 giây) và đăng ký session-cleanup vào JobRegistry', async () => {
    const context = await NestFactory.createApplicationContext(AppWithSsm, { logger: false });
    expect(context.get(SESSION_TTL_SECONDS, { strict: false })).toBe(24 * 3600);
    expect(context.get(JobRegistry, { strict: false }).list().map((job) => job.name)).toContain('session-cleanup');
    await context.close();
  });

  it('PLAN-4/TK-10: route GET /api/mail/threads có trong AppModule: không phiên thì 401, không phải 404', async () => {
    const app = await NestFactory.create<NestExpressApplication>(AppWithSsm, { logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const response = await fetch(`${await app.getUrl()}/api/mail/threads?view=inbox`);
      expect(response.status).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('PLAN-4/TK-61, DSN-1/CMP-12: tải tệp lên (POST, PATCH, HEAD) và POST /api/mail/drafts có trong AppModule: không phiên thì 401, không phải 404 hay 501', async () => {
    const app = await NestFactory.create<NestExpressApplication>(AppWithSsm, { logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const url = await app.getUrl();
      const json = { 'content-type': 'application/json' };
      const calls = [
        fetch(`${url}/api/mail/uploads`, { method: 'POST', headers: json, body: '{}' }),
        fetch(`${url}/api/mail/uploads/x`, { method: 'PATCH', headers: { 'content-type': 'application/offset+octet-stream', 'upload-offset': '0' }, body: 'a' }),
        fetch(`${url}/api/mail/uploads/x`, { method: 'HEAD' }),
        fetch(`${url}/api/mail/drafts`, { method: 'POST', headers: json, body: '{}' }),
      ];
      expect((await Promise.all(calls)).map((response) => response.status)).toEqual([401, 401, 401, 401]);
    } finally {
      await app.close();
    }
  });

  it('SPEC-4/AC-25, DSN-1/API-91: GET /api/config/limits có trong AppModule: không phiên thì 401, phiên alias thì 200 với bốn giới hạn từ cấu hình', async () => {
    const app = await NestFactory.create<NestExpressApplication>(AppWithSsm, { logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const url = `${await app.getUrl()}/api/config/limits`;
      expect((await fetch(url)).status).toBe(401);
      // Cùng một đối tượng với SESSION_READER của SessionGuard (useExisting): thay phần đọc phiên để khỏi cần Postgres.
      app.get(CookieSessionReader).read = async () => ({ accountId: 'alias-1', role: 'alias' });
      const response = await fetch(url);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        attachmentPerMailBytes: 26_214_400,
        driveUploadBytes: 268_435_456,
        unsentUploadPerAliasBytes: 52_428_800,
        driveQuotaPerAliasBytes: 10_737_418_240,
      });
    } finally {
      await app.close();
    }
  });

  it('PLAN-3/TK-51, DSN-1/API-81: POST /internal/gmail/push có trong AppModule: không có OIDC thì 401, không phải 404', async () => {
    const app = await NestFactory.create<NestExpressApplication>(AppWithSsm, { logger: false });
    await app.listen(0, '127.0.0.1');
    try {
      const response = await fetch(`${await app.getUrl()}/internal/gmail/push`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      expect(response.status).toBe(401);
    } finally {
      await app.close();
    }
  });

  it('PLAN-3/TK-51, DSN-1/CMP-13: WorkerModule dựng được từ cấu hình đủ và đăng ký job mail-sync vào JobRegistry', async () => {
    const context = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    expect(context.get(JobRegistry, { strict: false }).list().map((job) => job.name)).toContain('mail-sync');
    await context.close();
  });

  it('PLAN-3/TK-53: WorkerModule đăng ký đủ ba job slot-reservation-sweep, reconciliation, delegation-health', async () => {
    const context = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    expect(context.get(JobRegistry, { strict: false }).list().map((job) => job.name)).toEqual(
      expect.arrayContaining(['slot-reservation-sweep', 'reconciliation', 'delegation-health']),
    );
    await context.close();
  });

  it('PLAN-4/TK-61, DSN-1/CMP-12: WorkerModule đăng ký job mail-purge (PurgeJob) vào JobRegistry', async () => {
    const context = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
    expect(context.get(JobRegistry, { strict: false }).list().map((job) => job.name)).toContain('mail-purge');
    await context.close();
  });

  it('decorator metadata chạy qua SWC: provider được tiêm theo kiểu của tham số constructor', async () => {
    const context = await NestFactory.createApplicationContext(ProbeModule, { logger: false });
    expect(context.get(Consumer).dependency).toBeInstanceOf(Dependency);
    await context.close();
  });
});
