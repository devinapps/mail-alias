import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { GoogleAccessRequest } from '../../src/google/google-auth.service';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { DRIVE_SCOPE, DriveApiError, DriveClient } from '../../src/google/drive.client';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { testAddress } from '../support/accounts';
import { FakeDrive } from '../support/fake-drive';

// PLAN-10/TK-01, DSN-3/CMP-04, DSN-3/IC-08: client Drive qua mạo danh hub, chạy qua HTTP thật tới máy chủ Drive giả.
const HUB = testAddress('hub-drive');
const HUB_REF = { flow: GOOGLE_FLOW.hub, mailbox: HUB } as const;
const OWNER = '6f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f';
const TAG = `appProperties has { key='owner' and value='${OWNER}' }`;

class RecordingTokens {
  readonly requests: GoogleAccessRequest[] = [];
  async getAccessToken(request: GoogleAccessRequest): Promise<string> {
    this.requests.push(request);
    return `token-${this.requests.length}`;
  }
}

describe('client Drive (PLAN-10/TK-01)', () => {
  const fake = new FakeDrive();
  let tokens: RecordingTokens;
  let client: DriveClient;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.hubAddress = HUB;
    tokens = new RecordingTokens();
    client = new DriveClient(tokens, { baseUrl: fake.baseUrl });
  });

  const folder = (name: string, parents?: string[]) =>
    client.createFile(HUB_REF, { name, mimeType: 'application/vnd.google-apps.folder', parents, appProperties: { owner: OWNER } });

  it('DSN-3/RZ-13: mọi permissions.create mang sendNotificationEmail=false, kể cả khi người gọi không nêu', async () => {
    const root = await folder('a');
    await client.createPermission(HUB_REF, root.id, { role: 'reader', emailAddress: 'x@example.invalid' });
    await client.createPermission(HUB_REF, root.id, { role: 'writer', emailAddress: 'y@example.invalid' });
    const creates = fake.calls.filter((call) => call.operation === 'permissions.create');
    expect(creates).toHaveLength(2);
    for (const call of creates) expect(call.query.sendNotificationEmail).toBe('false');
    expect(creates.map((call) => call.body)).toEqual([
      { type: 'user', role: 'reader', emailAddress: 'x@example.invalid' },
      { type: 'user', role: 'writer', emailAddress: 'y@example.invalid' },
    ]);
  });

  it('DSN-3/RZ-03: truy vấn list của người gọi đi nguyên vẹn tới Google, kèm orderBy, pageSize, pageToken', async () => {
    const root = await folder('root');
    const q = `${TAG} and trashed=false and '${root.id}' in parents`;
    const page = await client.listFiles(HUB_REF, { q, orderBy: 'folder,modifiedTime desc', pageSize: 100 });
    const list = fake.calls.at(-1)!;
    expect(list.operation).toBe('files.list');
    expect(list.query).toMatchObject({ q, orderBy: 'folder,modifiedTime desc', pageSize: '100' });
    expect(page.files).toEqual([]);
    await client.listFiles(HUB_REF, { q, pageToken: 'abc' });
    expect(fake.calls.at(-1)!.query.pageToken).toBe('abc');
  });

  it('DSN-3/RZ-10: phiên resumable chỉ trả URL phiên (không token); PUT sai cỡ khai báo bị từ chối', async () => {
    const root = await folder('root');
    const session = await client.startResumableUpload(
      HUB_REF,
      { name: 'b.txt', parents: [root.id], appProperties: { owner: OWNER } },
      { size: 5, origin: 'https://app.example.invalid' },
    );
    expect(Object.keys(session)).toEqual(['sessionUrl']);
    expect(session.sessionUrl).not.toContain('token-');
    const start = fake.calls.at(-1)!;
    expect(start).toMatchObject({ operation: 'upload.start', query: { uploadType: 'resumable' } });
    expect(start.headers['x-upload-content-length']).toBe('5');
    expect(start.headers.origin).toBe('https://app.example.invalid');
    expect((await fetch(session.sessionUrl, { method: 'PUT', body: 'abcdef' })).status).toBe(400);
    const ok = await fetch(session.sessionUrl, { method: 'PUT', body: 'abcde' });
    expect(ok.status).toBe(200);
    const file = (await ok.json()) as { id: string };
    expect(await client.getFile(HUB_REF, file.id, 'id,size,appProperties,parents')).toEqual({
      id: file.id,
      size: '5',
      appProperties: { owner: OWNER },
      parents: [root.id],
    });
  });

  it('DSN-3/IC-08: mỗi lời gọi xin token mới scope drive.file cho đúng hub, gửi Bearer', async () => {
    const root = await folder('root');
    await client.getFile(HUB_REF, root.id, 'id');
    expect(DRIVE_SCOPE).toBe('https://www.googleapis.com/auth/drive.file');
    expect(GOOGLE_SCOPES.drive_file).toBe(DRIVE_SCOPE);
    expect(GOOGLE_SCOPES.drive_readonly).toBe('https://www.googleapis.com/auth/drive.readonly');
    expect(tokens.requests).toEqual([
      { flow: GOOGLE_FLOW.hub, mailbox: HUB, scope: DRIVE_SCOPE },
      { flow: GOOGLE_FLOW.hub, mailbox: HUB, scope: DRIVE_SCOPE },
    ]);
    expect(fake.calls.map((call) => call.authorization)).toEqual(['Bearer token-1', 'Bearer token-2']);
  });

  it('update đổi tên, di chuyển, trashed; delete; permissions list và delete', async () => {
    const a = await folder('a');
    const b = await folder('b');
    const child = await folder('c', [a.id]);
    const moved = await client.updateFile(HUB_REF, child.id, { name: 'c2', appProperties: { trashedFrom: a.id } }, { addParents: b.id, removeParents: a.id });
    expect(fake.calls.at(-1)!.query).toMatchObject({ addParents: b.id, removeParents: a.id });
    expect(moved).toMatchObject({ id: child.id, name: 'c2' });
    await client.updateFile(HUB_REF, child.id, { trashed: true });
    expect(await client.getFile(HUB_REF, child.id, 'parents,trashed,explicitlyTrashed,appProperties')).toEqual({
      parents: [b.id],
      trashed: true,
      explicitlyTrashed: true,
      appProperties: { owner: OWNER, trashedFrom: a.id },
    });
    const permission = await client.createPermission(HUB_REF, a.id, { role: 'commenter', emailAddress: 'Z@Example.invalid' });
    expect(permission).toMatchObject({ role: 'commenter', emailAddress: 'z@example.invalid' });
    const listed = await client.listPermissions(HUB_REF, a.id);
    expect(listed.map((p) => p.role).sort()).toEqual(['commenter', 'owner']);
    await client.deletePermission(HUB_REF, a.id, permission.id);
    await expect(client.deletePermission(HUB_REF, a.id, permission.id)).rejects.toMatchObject({ status: 404, reason: 'notFound' });
    await client.deleteFile(HUB_REF, child.id);
    await expect(client.deleteFile(HUB_REF, child.id)).rejects.toMatchObject({ status: 404, reason: 'notFound' });
  });

  it('export và tải nội dung; Google từ chối export vì cỡ thành DriveApiError exportSizeLimitExceeded', async () => {
    const doc = await client.createFile(HUB_REF, { name: 'd', mimeType: 'application/vnd.google-apps.document', appProperties: { owner: OWNER } });
    const exported = await client.exportFile(HUB_REF, doc.id, 'application/pdf');
    expect(exported.contentType).toBe('application/pdf');
    expect((await new Response(exported.body).text()).length).toBeGreaterThan(0);
    fake.exportTooLarge.add(doc.id);
    await expect(client.exportFile(HUB_REF, doc.id, 'application/pdf')).rejects.toMatchObject({ status: 403, reason: 'exportSizeLimitExceeded' });
    const plain = fake.seed({ name: 'p.txt', mimeType: 'text/plain', content: 'xin chao', appProperties: { owner: OWNER } });
    expect(await new Response((await client.downloadFile(HUB_REF, plain.id)).body).text()).toBe('xin chao');
  });

  it('lỗi Google thành DriveApiError(status, reason, retryAfter); không mang thân phản hồi', async () => {
    fake.failNext('files.create', { status: 403, reason: 'storageQuotaExceeded', message: 'chi tiết bí mật', retryAfterSeconds: 7 });
    const error = await folder('x').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DriveApiError);
    expect(error).toMatchObject({ status: 403, reason: 'storageQuotaExceeded', retryAfterSeconds: 7 });
    expect(String((error as Error).message)).not.toContain('bí mật');
    await expect(client.getFile(HUB_REF, 'khong-co', 'id')).rejects.toMatchObject({ status: 404, reason: 'notFound' });
  });
});
