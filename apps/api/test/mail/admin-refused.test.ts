import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DraftsController } from '../../src/temp-files/drafts.controller';
import { StagedFileRepository } from '../../src/temp-files/staged-file.repository';
import { TempFileStore } from '../../src/temp-files/temp-file-store';
import { TempFilesModule } from '../../src/temp-files/temp-files.module';
import { UploadService } from '../../src/temp-files/upload.service';
import { seedAccount } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { type DiscoveredRoute, discoverRoutes } from '../support/routes';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-59, SPEC-3/R-29, DSN-1/RZ-73: không route /api/mail hay /api/files nào mở cho phiên admin.
const PASSWORD = 'Aa1!aaaa';
const tempDir = mkdtempSync(join(tmpdir(), 'admin-refused-'));

// Bản soạn (DraftsController) chưa được nối vào module nào của app (TK-61): test tự nối để quét cả route đó.
@Module({
  controllers: [DraftsController],
  providers: [UploadService, StagedFileRepository, { provide: TempFileStore, useValue: new TempFileStore(tempDir) }],
})
class DraftsProbeModule {}

describe('phiên admin bị chặn ở mọi route /api/mail và /api/files (PLAN-4/TK-59)', () => {
  let harness: Harness;
  let routes: DiscoveredRoute[];
  let cookie: string;

  beforeAll(async () => {
    harness = await startHarness([TempFilesModule.register({ tempDir }), DraftsProbeModule]);
    routes = discoverRoutes(harness.app).filter((route) => route.path.startsWith('/api/mail') || route.path.startsWith('/api/files'));
    const { account } = await seedAccount(harness.pool, { role: 'admin', hubId: null, password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    cookie = (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  const call = (method: string, path: string, session: string | null) =>
    fetch(`${harness.baseUrl}${path.replace(/:\w+/g, 'x1')}`, {
      method,
      headers: { ...(session ? { cookie: session } : {}), 'content-type': 'application/json' },
      ...(['GET', 'HEAD', 'DELETE'].includes(method) ? {} : { body: '{}' }),
    });
  const read = async (response: Response) => (await response.json()) as { code: string; details?: { reason?: string } };

  it('SPEC-3/AC-58 quét metadata: mọi route /api/mail và /api/files (kể cả tải tệp lên và bản soạn) chỉ khai @Roles("alias"), không công khai', () => {
    const paths = routes.map((route) => `${route.method} ${route.path}`);
    expect(paths).toEqual(expect.arrayContaining(['GET /api/mail/threads', 'POST /api/mail/send', 'GET /api/mail/search', 'GET /api/files/:token', 'POST /api/mail/uploads', 'POST /api/mail/drafts']));
    expect(routes.filter((route) => route.public || route.roles?.length !== 1 || route.roles[0] !== 'alias')).toEqual([]);
  });

  it('SPEC-3/AC-58 admin gọi từng route quét được: không route nào cho qua; route không nhắm đối tượng nhận 403 kèm lý do admin_has_no_mailbox, route nhắm id nhận 404 không details', async () => {
    for (const route of routes) {
      const response = await call(route.method, route.path, cookie);
      const label = `${route.method} ${route.path}`;
      expect([403, 404], label).toContain(response.status);
      if (route.method === 'HEAD') continue; // HEAD không có thân để đọc lý do
      const body = await read(response);
      if (response.status === 403) expect(body.details?.reason, label).toBe('admin_has_no_mailbox');
      else expect(body.details, label).toBeUndefined();
    }
  });

  it('SPEC-3/AC-58 Inbox, gửi, tìm và tải tệp bằng link: 403 kèm admin_has_no_mailbox; mở thư, nội dung, trả lời, đánh dấu đọc và tải đính kèm: 404', async () => {
    for (const [method, path] of [['GET', '/api/mail/threads?view=inbox'], ['POST', '/api/mail/send'], ['GET', '/api/mail/search?q=x'], ['GET', '/api/files/x1']] as const) {
      const response = await call(method, path, cookie);
      expect(response.status, path).toBe(403);
      expect((await read(response)).details?.reason, path).toBe('admin_has_no_mailbox');
    }
    for (const [method, path] of [['GET', '/api/mail/threads/x1'], ['GET', '/api/mail/messages/x1/body'], ['GET', '/api/mail/messages/x1/compose'], ['POST', '/api/mail/threads/x1/read'], ['POST', '/api/mail/messages/x1/attachments/p1/link']] as const) {
      const response = await call(method, path, cookie);
      expect(response.status, path).toBe(404);
      expect((await read(response)).details, path).toBeUndefined();
    }
  });

  it('SPEC-3/AC-58 không phiên thì mọi route trả 401', async () => {
    for (const route of routes) expect((await call(route.method, route.path, null)).status, `${route.method} ${route.path}`).toBe(401);
  });
});
