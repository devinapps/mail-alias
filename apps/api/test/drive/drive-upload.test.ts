import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../../src/common/config/config.module';
import type { AppConfig } from '../../src/common/config/config.schema';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { AliasDriveRootRepository } from '../../src/drive/alias-root/alias-root.repository';
import { AliasDriveRootService } from '../../src/drive/alias-root/alias-root.service';
import { DriveReadService } from '../../src/drive/drive-read.service';
import { UploadSessionJob } from '../../src/drive/upload/upload-session.job';
import { DriveClient } from '../../src/google/drive.client';
import { JobRegistry } from '../../src/jobs/job-registry';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeDrive, type FakeDriveFile } from '../support/fake-drive';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-10/TK-09, DSN-3/API-03, API-08, API-09: dung lượng, mở phiên tải, xác nhận sau tải qua HTTP thật, PostgreSQL thật và Drive giả.
const PASSWORD = 'Aa1!aaaa';
const FOLDER = 'application/vnd.google-apps.folder';
const CAP = 10_737_418_240;
const MAX = 268_435_456;
type Fixture = { params?: Record<string, string>; status?: number; body?: Record<string, unknown> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;

interface Alias {
  id: string;
  cookie: string;
}

describe('Tải lên Drive: GET /api/drive/usage, POST /api/drive/uploads, POST /api/drive/uploads/:sessionId/complete (PLAN-10/TK-09)', () => {
  const fake = new FakeDrive();
  let harness: Harness;
  let pool: Pool;
  let roots: AliasDriveRootService;
  let config: AppConfig;
  let a: Alias;
  let b: Alias;
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0042_drive.sql'), 'utf8'));
    config = harness.app.get(CONFIG);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    config.limits.drive_upload_bytes = MAX;
    config.limits.drive_quota_per_alias_bytes = CAP;
    const client = new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl, fetch: (input, init) => fetch(input, init) });
    roots = new AliasDriveRootService(new AliasDriveRootRepository(pool), client);
    Object.assign(harness.app.get(DriveReadService) as object, { client, roots });
    const hubAddress = testAddress(`hub-u-${(sequence += 1)}-${Date.now()}`);
    fake.hubAddress = hubAddress;
    const hubId = await seedHub(pool, { address: hubAddress });
    a = await alias(hubId, 'alias-a');
    b = await alias(hubId, 'alias-b');
  });

  async function alias(hubId: string, label: string): Promise<Alias> {
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`${label}-${sequence}-${Date.now()}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return { id: account.id, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  }
  const post = (path: string, body: unknown, who: Alias = a) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: who.cookie }, body: JSON.stringify(body) });
  const open = (parentId: string, name: string, size: number, who: Alias = a) => post('/api/drive/uploads', { parentId, name, size }, who);
  const complete = (sessionId: string, who: Alias = a) => post(`/api/drive/uploads/${encodeURIComponent(sessionId)}/complete`, {}, who);
  const usage = async (who: Alias = a) => {
    const response = await fetch(`${harness.baseUrl}/api/drive/usage`, { headers: { cookie: who.cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as Record<string, unknown>;
  };
  const put = (uploadUrl: string, bytes: Buffer) => fetch(uploadUrl, { method: 'PUT', body: bytes });
  // Mục đã có của alias với cỡ tùy ý (Drive giả ghi size theo nội dung; đặt thẳng để có cỡ lớn).
  const holding = (owner: Alias, parent: string, size: number, extra: { trashed?: boolean } = {}): FakeDriveFile => {
    const file = fake.seed({ name: `co-${size}`, parents: [parent], appProperties: { owner: owner.id }, mimeType: 'application/pdf', trashed: extra.trashed });
    file.size = size;
    return file;
  };
  const sessionRow = async (id: string) => (await pool.query<{ status: string }>('SELECT status FROM drive_upload_session WHERE id = $1', [id])).rows[0];
  async function upload(parent: string, name: string, size: number): Promise<Response> {
    const opened = await open(parent, name, size);
    expect(opened.status).toBe(201);
    const { sessionId, uploadUrl } = (await opened.json()) as { sessionId: string; uploadUrl: string };
    expect((await put(uploadUrl, Buffer.alloc(size))).status).toBe(200);
    return complete(sessionId);
  }

  it('hợp đồng fixtures/drive-usage.*, drive-upload-*: phản hồi đúng khóa, kiểu và mã lỗi', async () => {
    const root = await roots.ensure(a.id);
    const usageFixture = fixture('drive-usage.response.json');
    holding(a, root, usageFixture.body!.usedBytes as number);
    expect(await usage()).toEqual(usageFixture.body);

    const request = fixture('drive-upload-open.request.json').body as { name: string; size: number };
    const openFixture = fixture('drive-upload-open.response.json');
    const opened = await open(root, request.name, request.size);
    expect(opened.status).toBe(openFixture.status);
    const session = (await opened.json()) as Record<string, unknown>;
    expect(Object.keys(session).sort()).toEqual(Object.keys(openFixture.body!).sort());
    expect(typeof session.sessionId).toBe('string');
    expect(String(session.uploadUrl)).toMatch(/uploadType=resumable&upload_id=/);
    expect((await put(String(session.uploadUrl), Buffer.alloc(request.size))).status).toBe(200);
    const completeFixture = fixture('drive-upload-complete.response.json');
    const done = await complete(String(session.sessionId));
    expect(done.status).toBe(completeFixture.status);
    const { item } = (await done.json()) as { item: Record<string, unknown> };
    const expected = completeFixture.body!.item as Record<string, unknown>;
    expect(Object.keys(item).sort()).toEqual(Object.keys(expected).sort());
    expect({ ...item, id: expected.id, modifiedAt: expected.modifiedAt }).toEqual(expected);

    const tooLarge = fixture('drive-upload-open.too-large.response.json');
    const rejected = await open(root, 'lon.bin', MAX + 1);
    expect(rejected.status).toBe(tooLarge.status);
    expect(await rejected.json()).toMatchObject(tooLarge.body!);
  });

  it('SPEC-9/AC-17 cỡ tối đa 256 MB: file 0 byte và file đúng 268 435 456 byte đều tải thành công', async () => {
    const root = await roots.ensure(a.id);
    const empty = await upload(root, 'rong.txt', 0);
    expect(empty.status).toBe(200);
    expect(((await empty.json()) as { item: { size: number } }).item.size).toBe(0);
    const full = await upload(root, 'day.bin', MAX);
    expect(full.status).toBe(200);
    expect(((await full.json()) as { item: { size: number } }).item.size).toBe(MAX);
  });

  it('SPEC-9/AC-18 file 268 435 457 byte: bị từ chối ngay, nêu 256 MB, không mở phiên tải nào', async () => {
    const root = await roots.ensure(a.id);
    fake.calls.length = 0;
    const rejected = await open(root, 'lon.bin', 268_435_457);
    expect(rejected.status).toBe(413);
    expect(await rejected.json()).toMatchObject({ code: 'FILE_TOO_LARGE', details: { max: 268_435_456 } });
    expect(fake.callCount('upload.start')).toBe(0);
    expect((await pool.query('SELECT 1 FROM drive_upload_session WHERE account_id = $1', [a.id])).rowCount).toBe(0);
  });

  it('SPEC-9/AC-19 file lưu ra lớn hơn kích thước khai báo: file bị gỡ, lượt tải báo lỗi', async () => {
    const root = await roots.ensure(a.id);
    fake.nextUploadStoredSize = 2048;
    const opened = (await (await open(root, 'hop-dong.pdf', 1024)).json()) as { sessionId: string; uploadUrl: string };
    expect((await put(opened.uploadUrl, Buffer.alloc(1024))).status).toBe(200);
    const stored = fake.calls.find((call) => call.operation === 'upload.put');
    expect(stored).toBeDefined();
    const response = await complete(opened.sessionId);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'SIZE_MISMATCH' });
    expect(fake.callCount('files.delete')).toBe(1);
    expect((await usage()).usedBytes).toBe(0);
    expect((await sessionRow(opened.sessionId))?.status).toBe('failed');
  });

  it('SPEC-9/AC-20 hạn mức 10 737 418 240, đang dùng 10 736 369 664 gồm cả Trash: file 1 048 576 byte được tải, dung lượng đúng bằng hạn mức', async () => {
    const root = await roots.ensure(a.id);
    holding(a, root, 10_736_369_664 - 1000);
    holding(a, root, 1000, { trashed: true });
    expect(await usage()).toEqual({ usedBytes: 10_736_369_664, capBytes: CAP });
    const done = await upload(root, 'vua.bin', 1_048_576);
    expect(done.status).toBe(200);
    expect(await usage()).toEqual({ usedBytes: CAP, capBytes: CAP });
  });

  it('SPEC-9/AC-21 đang dùng 10 736 369 664: file 1 048 577 byte bị từ chối, nêu cỡ cần, chỗ còn lại, hạn mức', async () => {
    const root = await roots.ensure(a.id);
    holding(a, root, 10_736_369_664);
    fake.calls.length = 0;
    const rejected = await open(root, 'thua.bin', 1_048_577);
    expect(rejected.status).toBe(409);
    expect(await rejected.json()).toMatchObject(fixture('drive-upload-open.quota.response.json').body!);
    expect(fake.callCount('upload.start')).toBe(0);
  });

  it('SPEC-9/AC-22 không đọc được dung lượng đang dùng: tải bị từ chối "không kiểm được dung lượng", không mở phiên', async () => {
    const root = await roots.ensure(a.id);
    fake.failNext('files.list', { status: 500 });
    const rejected = await open(root, 'a.pdf', 10);
    expect(rejected.status).toBe(503);
    expect(await rejected.json()).toMatchObject({ code: 'USAGE_UNAVAILABLE' });
    expect(fake.callCount('upload.start')).toBe(0);
    expect((await pool.query('SELECT 1 FROM drive_upload_session WHERE account_id = $1', [a.id])).rowCount).toBe(0);
    fake.failNext('files.list', { status: 500 });
    expect(await usage()).toEqual({ unavailable: true });
  });

  it('SPEC-9/AC-23 Google từ chối vì kho chung đầy, A còn dưới hạn mức: lỗi riêng ORG_STORAGE_FULL, khác QUOTA_EXCEEDED', async () => {
    const root = await roots.ensure(a.id);
    fake.failNext('upload.start', { status: 403, reason: 'storageQuotaExceeded', message: 'The user has exceeded their Drive storage quota' });
    const rejected = await open(root, 'a.pdf', 10);
    expect(rejected.status).toBe(507);
    expect(await rejected.json()).toMatchObject({ code: 'ORG_STORAGE_FULL' });
  });

  it('SPEC-9/AC-27 phiên tải lên chỉ cho một file đúng cỡ: tải file thứ hai hay đổi cỡ qua phiên đó bị Google từ chối', async () => {
    const root = await roots.ensure(a.id);
    const opened = (await (await open(root, 'mot.bin', 100)).json()) as { sessionId: string; uploadUrl: string };
    const start = fake.calls.find((call) => call.operation === 'upload.start')!;
    expect(start.headers['x-upload-content-length']).toBe('100');
    expect(start.body).toMatchObject({ name: 'mot.bin', parents: [root], appProperties: { owner: a.id, upload: opened.sessionId } });
    expect((await put(opened.uploadUrl, Buffer.alloc(101))).status).toBe(400);
    expect((await put(opened.uploadUrl, Buffer.alloc(100))).status).toBe(200);
    expect((await put(opened.uploadUrl, Buffer.alloc(100))).status).toBe(404);
    expect(opened.uploadUrl).not.toContain('token');
  });

  it('SPEC-9/AC-79 chỉ còn chỗ cho một file 600 MB: hai lượt mở cùng lúc thì đúng một được nhận, lượt kia bị từ chối vì hạn mức', async () => {
    const size = 600 * 1_048_576;
    config.limits.drive_upload_bytes = 1_073_741_824;
    const root = await roots.ensure(a.id);
    holding(a, root, CAP - size);
    const replies = await Promise.all([open(root, 'mot.bin', size), open(root, 'hai.bin', size)]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    const refused = replies.find((reply) => reply.status === 409)!;
    expect(await refused.json()).toMatchObject({ code: 'QUOTA_EXCEEDED', details: { needed: size, left: 0, cap: CAP } });
  });

  it('SPEC-9/AC-80 thư mục và Google Doc không báo cỡ: tính 0 byte', async () => {
    const root = await roots.ensure(a.id);
    fake.seed({ name: 'thu-muc', parents: [root], appProperties: { owner: a.id }, mimeType: FOLDER });
    fake.seed({ name: 'van-ban', parents: [root], appProperties: { owner: a.id }, mimeType: 'application/vnd.google-apps.document', content: 'chu' });
    holding(a, root, 500);
    holding(b, root, 9999);
    expect(await usage()).toEqual({ usedBytes: 500, capBytes: CAP });
  });

  it('SPEC-9/AC-92 file lưu ra nhỏ hơn cỡ khai báo: báo lỗi, không đánh dấu xong', async () => {
    const root = await roots.ensure(a.id);
    fake.nextUploadStoredSize = 10;
    const opened = (await (await open(root, 'thieu.pdf', 1024)).json()) as { sessionId: string; uploadUrl: string };
    expect((await put(opened.uploadUrl, Buffer.alloc(1024))).status).toBe(200);
    const response = await complete(opened.sessionId);
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ code: 'SIZE_MISMATCH' });
    expect((await sessionRow(opened.sessionId))?.status).toBe('failed');
  });

  it('DSN-3/RZ-08 phiên open giữ chỗ hạn mức tới khi xong; phiên của alias khác hay id lạ trả 404', async () => {
    config.limits.drive_quota_per_alias_bytes = 1000;
    const root = await roots.ensure(a.id);
    const first = (await (await open(root, 'a.bin', 600)).json()) as { sessionId: string; uploadUrl: string };
    expect((await open(root, 'b.bin', 600)).status).toBe(409);
    expect((await complete(first.sessionId, b)).status).toBe(404);
    expect((await complete('khong-co')).status).toBe(404);
    expect((await sessionRow(first.sessionId))?.status).toBe('open');
  });

  it('DSN-3/DM-14 job dọn: phiên open quá 24 giờ bị đánh failed và thôi giữ chỗ hạn mức', async () => {
    config.limits.drive_quota_per_alias_bytes = 1000;
    const root = await roots.ensure(a.id);
    const old = (await (await open(root, 'cu.bin', 600)).json()) as { sessionId: string };
    const fresh = (await (await open(root, 'moi.bin', 100)).json()) as { sessionId: string };
    await pool.query("UPDATE drive_upload_session SET created_at = now() - interval '24 hours 1 minute' WHERE id = $1", [old.sessionId]);
    await new UploadSessionJob(pool).run({ logger: { info: () => undefined } } as never);
    expect((await sessionRow(old.sessionId))?.status).toBe('failed');
    expect((await sessionRow(fresh.sessionId))?.status).toBe('open');
    expect((await open(root, 'tiep.bin', 600)).status).toBe(201);
  });

  it('DSN-3/DM-14 job dọn phiên tải được đăng ký vào JobRegistry', () => {
    const names = harness.app.get(JobRegistry, { strict: false }).list().map((job) => job.name);
    expect(names).toContain('drive-upload-session-cleanup');
  });
});
