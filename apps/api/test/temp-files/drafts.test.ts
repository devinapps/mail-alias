import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { DraftsController } from '../../src/temp-files/drafts.controller';
import { TempFilesModule } from '../../src/temp-files/temp-files.module';
import { UploadService } from '../../src/temp-files/upload.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-40, DSN-1/API-70, API-71, API-75: bản soạn và gỡ tệp tạm.
const PASSWORD = 'Aa1!aaaa';
const MB = 1_048_576;
const STREAM = 'application/offset+octet-stream';

// TempFilesModule chưa đăng ký DraftsController (temp-files.module.ts ngoài Files của TK-40): test gắn nó qua module riêng.
@Module({})
class DraftsTestModule {
  static register(tempDir: string) {
    return { module: DraftsTestModule, imports: [TempFilesModule.register({ tempDir })], controllers: [DraftsController], providers: [UploadService] };
  }
}

describe('drafts và DELETE uploads (PLAN-4/TK-40)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let tempDir: string;
  let a: { id: string; cookie: string };
  let b: { id: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'drafts-'));
    harness = await startHarness([DraftsTestModule.register(tempDir)]);
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0006_import_staged.sql'), 'utf8'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tempDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE staged_file');
    for (const name of readdirSync(tempDir)) rmSync(join(tempDir, name), { recursive: true, force: true });
    hubId = (await seedMailHub(pool, fake)).hubId;
    a = await login();
    b = await login();
  });

  const login = async () => {
    const { account } = await seedMailAlias(pool, hubId, { address: testAddress(`dr${(sequence += 1)}-${randomUUID().slice(0, 8)}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };
  const api = (who: { cookie: string }, method: string, path: string, body?: unknown) =>
    fetch(`${harness.baseUrl}${path}`, { method, headers: { cookie: who.cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const newDraft = async (who: { cookie: string }): Promise<string> => {
    const response = await api(who, 'POST', '/api/mail/drafts');
    expect(response.status).toBe(201);
    return ((await response.json()) as { draftId: string }).draftId;
  };
  const upload = (who: { cookie: string }, draftId: string, size: number) => api(who, 'POST', '/api/mail/uploads', { draftId, name: 'tai-lieu.pdf', size, contentType: 'application/pdf' });
  const started = async (who: { cookie: string }, draftId: string, size: number): Promise<string> => {
    const response = await upload(who, draftId, size);
    expect(response.status).toBe(201);
    const id = ((await response.json()) as { uploadId: string }).uploadId;
    // Có byte thật trên đĩa để kiểm bản tạm bị xóa.
    const sent = await fetch(`${harness.baseUrl}/api/mail/uploads/${id}`, { method: 'PATCH', headers: { cookie: who.cookie, 'content-type': STREAM, 'upload-offset': '0' }, body: Buffer.alloc(1000, 1) });
    expect(sent.status).toBe(200);
    return id;
  };
  const onDisk = () => readdirSync(tempDir);
  const rowCount = async () => (await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM staged_file')).rows[0]!.n;

  it('POST /api/mail/drafts trả draftId mới mỗi lần', async () => {
    const first = await newDraft(a);
    expect(await newDraft(a)).not.toBe(first);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('SPEC-3/AC-106 gỡ tệp 10 MB rồi thêm tệp 10 MB, đóng bản soạn 20 MB rồi thêm tệp 20 MB: nhận ngay, bản tạm cũ không còn', async () => {
    // 52 428 800 byte tệp chưa gửi trong hai bản soạn.
    const one = await newDraft(a);
    const two = await newDraft(a);
    const ten = await started(a, one, 10 * MB);
    await started(a, one, 15 * MB);
    await started(a, two, 20 * MB);
    await started(a, two, 5 * MB);
    expect(await rowCount()).toBe(4);
    const three = await newDraft(a);
    expect((await upload(a, three, 10 * MB)).status).toBe(413);

    const removed = await api(a, 'DELETE', `/api/mail/uploads/${ten}`);
    expect(removed.status).toBe(204);
    expect(onDisk()).not.toContain(ten);
    expect(await rowCount()).toBe(3);
    expect((await upload(a, one, 10 * MB)).status).toBe(201);

    const closed = await api(a, 'DELETE', `/api/mail/drafts/${two}`);
    expect(closed.status).toBe(204);
    expect((await pool.query('SELECT 1 FROM staged_file WHERE draft_id = $1', [two])).rowCount).toBe(0);
    // Còn lại trên đĩa chỉ là tệp 15 MB của bản soạn một (tệp mới chỉ giữ chỗ, chưa có byte).
    expect(onDisk()).toHaveLength(1);
    expect((await upload(a, three, 20 * MB)).status).toBe(201);
  });

  it('SPEC-3/AC-77 alias B dùng tham chiếu của A: tải tiếp, đọc offset, gỡ tệp đều 404 và đóng bản soạn không đụng tệp của A', async () => {
    const draft = await newDraft(a);
    const id = await started(a, draft, 1 * MB);
    const resume = await fetch(`${harness.baseUrl}/api/mail/uploads/${id}`, { method: 'PATCH', headers: { cookie: b.cookie, 'content-type': STREAM, 'upload-offset': '1000' }, body: Buffer.alloc(10) });
    expect(resume.status).toBe(404);
    expect((await fetch(`${harness.baseUrl}/api/mail/uploads/${id}`, { method: 'HEAD', headers: { cookie: b.cookie } })).status).toBe(404);
    expect((await api(b, 'DELETE', `/api/mail/uploads/${id}`)).status).toBe(404);
    expect((await api(b, 'DELETE', `/api/mail/drafts/${draft}`)).status).toBe(204);
    // Của A còn nguyên.
    expect(await rowCount()).toBe(1);
    expect(onDisk()).toEqual([id]);
    expect(existsSync(join(tempDir, id))).toBe(true);
    expect((await fetch(`${harness.baseUrl}/api/mail/uploads/${id}`, { method: 'HEAD', headers: { cookie: a.cookie } })).headers.get('upload-offset')).toBe('1000');
  });
});
