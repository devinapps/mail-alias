import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeDrive } from './fake-drive';

// PLAN-10/TK-01, DSN-3/CMP-04: máy chủ Google Drive giả qua HTTP thật.
interface FileJson {
  id: string;
  name: string;
  files: FileJson[];
  nextPageToken?: string;
  permissions: { id: string; role: string; emailAddress: string }[];
  role: string;
  error: { code: number; errors: { reason: string }[] };
  [key: string]: unknown;
}

const TOKEN = 'token-hub-drive';
const HUB = 'hub-drive@example.invalid';
const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const FOLDER = 'application/vnd.google-apps.folder';
const tag = (owner: string) => `appProperties has { key='owner' and value='${owner}' }`;

describe('máy chủ Drive giả (PLAN-10/TK-01)', () => {
  const fake = new FakeDrive();
  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    fake.hubAddress = HUB;
  });

  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${fake.baseUrl}/${path}`, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, json: (text === '' || !text.startsWith('{') ? {} : JSON.parse(text)) as FileJson };
  };
  const list = async (q: string, extra = '') =>
    (await call('GET', `drive/v3/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent('nextPageToken,files(id,name)')}${extra}`)).json;
  const names = (page: FileJson) => page.files.map((f) => f.name);

  it('thiếu Authorization thì 401; id không có thì 404', async () => {
    expect((await fetch(`${fake.baseUrl}/drive/v3/files`)).status).toBe(401);
    expect((await call('GET', 'drive/v3/files/khong-co')).status).toBe(404);
  });

  it('files.list lọc theo thẻ owner, trashed, cha, name contains, fullText contains; truy vấn lạ thì 400', async () => {
    const root = fake.seed({ name: 'root', mimeType: FOLDER, appProperties: { owner: A } });
    fake.seed({ name: 'Bao cao.txt', parents: [root.id], content: 'doanh thu quy ba', appProperties: { owner: A } });
    fake.seed({ name: 'ghi chu.txt', parents: [root.id], content: 'khong lien quan', appProperties: { owner: A } });
    fake.seed({ name: 'bao cao B.txt', appProperties: { owner: B } });
    fake.seed({ name: 'bao cao cu.txt', parents: [root.id], trashed: true, appProperties: { owner: A } });
    expect(names(await list(`${tag(A)} and trashed=false and '${root.id}' in parents`, '&orderBy=name')).sort()).toEqual(['Bao cao.txt', 'ghi chu.txt']);
    expect(names(await list(`${tag(A)} and trashed=true`))).toEqual(['bao cao cu.txt']);
    expect(names(await list(`${tag(A)} and trashed=false and (name contains 'bao' or fullText contains 'bao')`))).toEqual(['Bao cao.txt']);
    expect(names(await list(`${tag(A)} and trashed=false and (name contains 'doanh' or fullText contains 'doanh')`))).toEqual(['Bao cao.txt']);
    expect(names(await list(`${tag(B)}`))).toEqual(['bao cao B.txt']);
    // Thoát dấu nháy và gạch chéo ngược theo cú pháp của Drive.
    fake.seed({ name: "it's \\ok", appProperties: { owner: A } });
    expect(names(await list(`${tag(A)} and name contains 'it\\'s \\\\'`))).toEqual(["it's \\ok"]);
    expect((await call('GET', `drive/v3/files?q=${encodeURIComponent('owner = 1')}`)).status).toBe(400);
  });

  it('orderBy folder, modifiedTime desc, name_natural và phân trang pageSize/pageToken', async () => {
    fake.seed({ name: 'f10', appProperties: { owner: A }, modifiedTime: '2026-01-03T00:00:00.000Z' });
    fake.seed({ name: 'f2', appProperties: { owner: A }, modifiedTime: '2026-01-01T00:00:00.000Z' });
    fake.seed({ name: 'dir', mimeType: FOLDER, appProperties: { owner: A }, modifiedTime: '2025-01-01T00:00:00.000Z' });
    fake.seed({ name: 'F1', appProperties: { owner: A }, modifiedTime: '2026-01-02T00:00:00.000Z' });
    expect(names(await list(tag(A), '&orderBy=folder,modifiedTime%20desc'))).toEqual(['dir', 'f10', 'F1', 'f2']);
    expect(names(await list(tag(A), '&orderBy=modifiedTime%20desc'))).toEqual(['f10', 'F1', 'f2', 'dir']);
    expect(names(await list(tag(A), '&orderBy=folder,name_natural'))).toEqual(['dir', 'F1', 'f2', 'f10']);
    const first = await list(tag(A), '&orderBy=name_natural%20desc&pageSize=3');
    expect(names(first)).toEqual(['f10', 'f2', 'F1']);
    const second = await list(tag(A), `&orderBy=name_natural%20desc&pageSize=3&pageToken=${first.nextPageToken!}`);
    expect(names(second)).toEqual(['dir']);
    expect(second.nextPageToken).toBeUndefined();
  });

  it('files.get theo fields; create thư mục; update tên, addParents/removeParents, trashed lan xuống con, appProperties gộp', async () => {
    const a = (await call('POST', 'drive/v3/files', { name: 'a', mimeType: FOLDER, appProperties: { owner: A } })).json;
    const b = (await call('POST', 'drive/v3/files', { name: 'b', mimeType: FOLDER, appProperties: { owner: A } })).json;
    const c = fake.seed({ name: 'c', parents: [a.id], content: 'abc', appProperties: { owner: A } });
    const fields = 'id,name,mimeType,parents,appProperties,trashed,explicitlyTrashed,size,quotaBytesUsed,modifiedTime';
    const got = (await call('GET', `drive/v3/files/${c.id}?fields=${fields}`)).json;
    expect(got).toMatchObject({ id: c.id, name: 'c', mimeType: 'text/plain', parents: [a.id], appProperties: { owner: A }, trashed: false, explicitlyTrashed: false, size: '3', quotaBytesUsed: '3' });
    expect(typeof got.modifiedTime).toBe('string');
    expect((await call('GET', `drive/v3/files/${a.id}?fields=size,quotaBytesUsed`)).json).toEqual({ quotaBytesUsed: '0' });
    await call('PATCH', `drive/v3/files/${c.id}?addParents=${b.id}&removeParents=${a.id}`, { name: 'c2', appProperties: { trashedFrom: a.id } });
    expect(fake.file(c.id)).toMatchObject({ name: 'c2', parents: [b.id], appProperties: { owner: A, trashedFrom: a.id } });
    await call('PATCH', `drive/v3/files/${b.id}`, { trashed: true });
    expect(fake.file(c.id)).toMatchObject({ trashed: true, explicitlyTrashed: false });
    expect(fake.file(b.id)).toMatchObject({ trashed: true, explicitlyTrashed: true });
    await call('PATCH', `drive/v3/files/${b.id}`, { trashed: false });
    expect(fake.file(c.id)).toMatchObject({ trashed: false });
  });

  it('files.delete xóa cả hậu duệ, lần hai 404', async () => {
    const a = fake.seed({ name: 'a', mimeType: FOLDER });
    const c = fake.seed({ name: 'c', parents: [a.id] });
    expect((await call('DELETE', `drive/v3/files/${a.id}`)).status).toBe(204);
    expect(fake.file(c.id)).toBeUndefined();
    expect((await call('DELETE', `drive/v3/files/${a.id}`)).status).toBe(404);
  });

  it('files.export: Doc ra PDF, quá cỡ cấu hình được trả 403 exportSizeLimitExceeded; alt=media trả nội dung', async () => {
    const doc = fake.seed({ name: 'd', mimeType: 'application/vnd.google-apps.document' });
    const pdf = await call('GET', `drive/v3/files/${doc.id}/export?mimeType=application%2Fpdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    fake.exportTooLarge.add(doc.id);
    const big = await call('GET', `drive/v3/files/${doc.id}/export?mimeType=application%2Fpdf`);
    expect([big.status, big.json.error.errors[0]?.reason]).toEqual([403, 'exportSizeLimitExceeded']);
    const txt = fake.seed({ name: 't', content: 'noi dung' });
    expect((await call('GET', `drive/v3/files/${txt.id}?alt=media`)).text).toBe('noi dung');
  });

  it('permissions create ghi sendNotificationEmail, list, delete; chia sẻ cho hub trả về mục owner', async () => {
    const a = fake.seed({ name: 'a' });
    const created = await call('POST', `drive/v3/files/${a.id}/permissions?sendNotificationEmail=false`, { type: 'user', role: 'reader', emailAddress: 'X@example.invalid' });
    expect(created.json).toMatchObject({ role: 'reader', emailAddress: 'x@example.invalid' });
    expect(fake.calls.at(-1)?.query.sendNotificationEmail).toBe('false');
    expect(fake.file(a.id)?.shared).toBe(true);
    const toHub = await call('POST', `drive/v3/files/${a.id}/permissions?sendNotificationEmail=false`, { type: 'user', role: 'writer', emailAddress: HUB });
    expect(toHub.json).toMatchObject({ role: 'owner', emailAddress: HUB });
    const listed = (await call('GET', `drive/v3/files/${a.id}/permissions`)).json.permissions;
    expect(listed.map((p) => [p.role, p.emailAddress])).toEqual([['owner', HUB], ['reader', 'x@example.invalid']]);
    expect((await call('DELETE', `drive/v3/files/${a.id}/permissions/${created.json.id}`)).status).toBe(204);
    expect((await call('DELETE', `drive/v3/files/${a.id}/permissions/${created.json.id}`)).status).toBe(404);
    expect(fake.file(a.id)?.shared).toBe(false);
  });

  it('phiên resumable: POST trả URL phiên; PUT nhận đúng cỡ khai báo, sai thì 400; cỡ lưu cấu hình được', async () => {
    const start = await call('POST', 'upload/drive/v3/files?uploadType=resumable', { name: 'u.bin', appProperties: { owner: A } }, { 'x-upload-content-length': '4' });
    expect(start.status).toBe(200);
    const session = start.headers.get('location')!;
    expect(session).toContain('upload_id=');
    expect((await fetch(session, { method: 'PUT', body: 'abc' })).status).toBe(400);
    fake.nextUploadStoredSize = 9;
    const done = await fetch(session, { method: 'PUT', body: 'abcd' });
    const file = (await done.json()) as FileJson;
    expect(fake.file(file.id)).toMatchObject({ name: 'u.bin', size: 9, appProperties: { owner: A } });
    expect(fake.callCount('upload.put')).toBe(2);
    expect((await fetch(session, { method: 'PUT', body: 'abcd' })).status).toBe(404);
  });

  it('storageQuotaExceeded theo yêu cầu qua failNext, rồi trả bình thường', async () => {
    fake.failNext('upload.start', { status: 403, reason: 'storageQuotaExceeded' });
    const failed = await call('POST', 'upload/drive/v3/files?uploadType=resumable', { name: 'u' }, { 'x-upload-content-length': '1' });
    expect([failed.status, failed.json.error.errors[0]?.reason]).toEqual([403, 'storageQuotaExceeded']);
    expect((await call('POST', 'upload/drive/v3/files?uploadType=resumable', { name: 'u' }, { 'x-upload-content-length': '1' })).status).toBe(200);
  });
});
