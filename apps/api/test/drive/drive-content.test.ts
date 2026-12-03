import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { AliasDriveRootRepository } from '../../src/drive/alias-root/alias-root.repository';
import { AliasDriveRootService } from '../../src/drive/alias-root/alias-root.service';
import { ContentService } from '../../src/drive/content/content.service';
import { DriveReadService } from '../../src/drive/drive-read.service';
import { DriveClient } from '../../src/google/drive.client';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeDrive } from '../support/fake-drive';

vi.setConfig({ testTimeout: 180_000 });

// PLAN-10/TK-10, DSN-3/API-10, API-11, API-12, RZ-10, RZ-15, RZ-16: tải về, export, tệp nén và xem trước qua HTTP thật, PostgreSQL thật, máy chủ Drive giả.
const PASSWORD = 'Aa1!aaaa';
const FOLDER = 'application/vnd.google-apps.folder';
const DOC = 'application/vnd.google-apps.document';
const SHEET = 'application/vnd.google-apps.spreadsheet';
type Fixture = { body?: Record<string, unknown>; params?: Record<string, string>; status?: number };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const downloadRequest = fixture('drive-download.request.json');
const downloadResponse = fixture('drive-download.response.json');
const exportTooLarge = fixture('drive-download.export-too-large.response.json');
const previewRequest = fixture('drive-preview.request.json');
const previewResponse = fixture('drive-preview.response.json');

interface Alias {
  id: string;
  address: string;
  cookie: string;
}
interface DownloadBody {
  url: string;
  name: string;
  missing: { id: string; name: string }[];
}
interface PreviewBody {
  name: string;
  size: number | null;
  kind: string;
  previewUrl: string | null;
}

const shape = (value: unknown): unknown => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.map(shape);
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value as object).map(([key, item]) => [key, shape(item)]).sort(([a], [b]) => String(a).localeCompare(String(b))));
  return typeof value;
};

describe('tải về và xem trước Drive của alias (PLAN-10/TK-10)', () => {
  const fake = new FakeDrive();
  let harness: Harness;
  let pool: Pool;
  let hubAddress: string;
  let a: Alias;
  let b: Alias;
  let rootA: string;
  let sequence = 0;
  let workDir: string;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0042_drive.sql'), 'utf8'));
    workDir = mkdtempSync(join(tmpdir(), 'drive-content-'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(workDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    fake.reset();
    const client = new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
    const roots = new AliasDriveRootService(new AliasDriveRootRepository(pool), client);
    Object.assign(harness.app.get(DriveReadService) as object, { client, roots });
    Object.assign(harness.app.get(ContentService) as object, { client });
    hubAddress = testAddress(`hub-c-${(sequence += 1)}-${Date.now()}`);
    fake.hubAddress = hubAddress;
    const hubId = await seedHub(pool, { address: hubAddress });
    a = await alias(hubId, 'alias-a');
    b = await alias(hubId, 'alias-b');
    rootA = await roots.ensure(a.id);
    await roots.ensure(b.id);
  });

  async function cookieOf(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  async function alias(hubId: string, label: string): Promise<Alias> {
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`${label}-${sequence}-${Date.now()}`), password: PASSWORD });
    return { id: account.id, address: account.address, cookie: await cookieOf(account.address) };
  }
  const seed = (owner: Alias, name: string, parent: string, extra: { mimeType?: string; content?: string; trashed?: boolean } = {}) =>
    fake.seed({ name, parents: [parent], appProperties: { owner: owner.id }, mimeType: extra.mimeType ?? 'text/plain', content: extra.content ?? '', trashed: extra.trashed });
  const download = (ids: string[], cookie: string) =>
    fetch(`${harness.baseUrl}/api/drive/downloads`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ ids }) });
  const okDownload = async (ids: string[], cookie: string): Promise<DownloadBody> => {
    const response = await download(ids, cookie);
    expect(response.status).toBe(200);
    return (await response.json()) as DownloadBody;
  };
  const preview = async (id: string, cookie: string): Promise<PreviewBody> => {
    const response = await fetch(`${harness.baseUrl}/api/drive/items/${encodeURIComponent(id)}/preview`, { headers: { cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as PreviewBody;
  };
  const content = (url: string, cookie: string | null) => fetch(`${harness.baseUrl}${url}`, { headers: cookie === null ? {} : { cookie } });
  const zipEntries = async (url: string): Promise<{ names: string[]; read: (name: string) => string }> => {
    const response = await content(url, a.cookie);
    expect(response.status).toBe(200);
    const file = join(workDir, `z-${Date.now()}-${Math.random()}.zip`);
    writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    const names = execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' }).split('\n').filter(Boolean).sort();
    return { names, read: (name: string) => execFileSync('unzip', ['-p', file, name], { encoding: 'utf8' }) };
  };

  it('API-10 khớp fixtures/drive-download.request.json và drive-download.response.json', async () => {
    const file = seed(a, 'bao-cao-q3.pdf', rootA, { mimeType: 'application/pdf', content: '%PDF-1.4 q3' });
    const ids = (downloadRequest.body!.ids as string[]).map(() => file.id);
    const response = await download(ids, a.cookie);
    expect(response.status).toBe(downloadResponse.status);
    const body = (await response.json()) as DownloadBody;
    expect(shape(body)).toEqual(shape(downloadResponse.body));
    expect(body.name).toBe(downloadResponse.body!.name);
    expect(body.missing).toEqual([]);
    expect(body.url).toMatch(/^\/api\/drive\/content\/[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it('API-12 khớp fixtures/drive-preview.request.json và drive-preview.response.json', async () => {
    const file = seed(a, 'bao-cao-q3.pdf', rootA, { mimeType: 'application/pdf', content: 'x'.repeat(204800) });
    expect(previewRequest.params!.id).toBeTruthy();
    const body = await preview(file.id, a.cookie);
    expect(shape(body)).toEqual(shape(previewResponse.body));
    expect({ name: body.name, size: body.size, kind: body.kind }).toEqual({ name: 'bao-cao-q3.pdf', size: 204800, kind: 'application/pdf' });
  });

  it('SPEC-9/AC-26 tải về và xem trước không đưa token Drive của hub hay link Google tới trình duyệt', async () => {
    const file = seed(a, 'anh.png', rootA, { mimeType: 'image/png', content: 'png-bytes' });
    const responses = [await download([file.id], a.cookie), await fetch(`${harness.baseUrl}/api/drive/items/${file.id}/preview`, { headers: { cookie: a.cookie } })];
    const bodies = await Promise.all(responses.map(async (response) => ({ text: await response.text(), headers: JSON.stringify([...response.headers.entries()]) })));
    const { url } = JSON.parse(bodies[0]!.text) as DownloadBody;
    const { previewUrl } = JSON.parse(bodies[1]!.text) as PreviewBody;
    const streamed = await content(url, a.cookie);
    const streamedHeaders = JSON.stringify([...streamed.headers.entries()]);
    expect(await streamed.text()).toBe('png-bytes');
    for (const text of [...bodies.map((body) => body.text + body.headers), streamedHeaders]) {
      expect(text).not.toContain(`token-${hubAddress}`);
      expect(text).not.toContain(fake.baseUrl);
      expect(text).not.toContain('googleapis');
      expect(text).not.toContain(hubAddress);
    }
    expect(url.startsWith('/api/drive/content/')).toBe(true);
    expect(previewUrl!.startsWith('/api/drive/content/')).toBe(true);
  });

  it('SPEC-9/AC-42 file 200 MB của A tải về nhận đúng tên gốc và nội dung y hệt', async () => {
    const file = seed(a, 'ban-ghi-200MB.bin', rootA, { mimeType: 'application/octet-stream' });
    const big = Buffer.alloc(200 * 1024 * 1024);
    for (let i = 0; i < big.length; i += 4096) big.writeUInt32LE((i * 2654435761) >>> 0, i);
    Object.assign(fake.file(file.id)!, { content: big, size: big.length });
    const expected = createHash('sha256').update(big).digest('hex');
    const body = await okDownload([file.id], a.cookie);
    expect(body.name).toBe('ban-ghi-200MB.bin');
    const response = await content(body.url, a.cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toContain("filename*=UTF-8''ban-ghi-200MB.bin");
    const hash = createHash('sha256');
    let length = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk);
      length += chunk.length;
    }
    expect(length).toBe(200 * 1024 * 1024);
    expect(hash.digest('hex')).toBe(expected);
  });

  it('SPEC-9/AC-43 Google Doc của A tải về nhận bản export PDF (Sheet ra Office XLSX)', async () => {
    const doc = seed(a, 'Ke hoach', rootA, { mimeType: DOC });
    const sheet = seed(a, 'Bang luong', rootA, { mimeType: SHEET });
    const docLink = await okDownload([doc.id], a.cookie);
    expect(docLink.name).toBe('Ke hoach.pdf');
    const docFile = await content(docLink.url, a.cookie);
    expect(docFile.status).toBe(200);
    expect(docFile.headers.get('content-type')).toBe('application/pdf');
    expect(docFile.headers.get('content-disposition')).toContain('attachment');
    expect(await docFile.text()).toBe('fake export application/pdf of Ke hoach');
    const sheetLink = await okDownload([sheet.id], a.cookie);
    expect(sheetLink.name).toBe('Bang luong.xlsx');
    const sheetFile = await content(sheetLink.url, a.cookie);
    expect(sheetFile.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(await sheetFile.text()).toBe('fake export application/vnd.openxmlformats-officedocument.spreadsheetml.sheet of Bang luong');
  });

  it('SPEC-9/AC-44 Google Doc vượt giới hạn export: thông báo nêu lý do kích thước và đề nghị mở trong trình soạn', async () => {
    const doc = seed(a, 'Tai lieu lon', rootA, { mimeType: DOC });
    fake.exportTooLarge.add(doc.id);
    const response = await download([doc.id], a.cookie);
    expect(response.status).toBe(exportTooLarge.status);
    expect(await response.json()).toMatchObject(exportTooLarge.body!);
  });

  it('SPEC-9/AC-45 chọn 3 file và 1 thư mục có thư mục con: một tệp nén có đủ các mục, giữ cấu trúc thư mục', async () => {
    const f1 = seed(a, 'mot.txt', rootA, { content: 'mot' });
    const f2 = seed(a, 'hai.txt', rootA, { content: 'hai' });
    const f3 = seed(a, 'ba.txt', rootA, { content: 'ba' });
    const folder = seed(a, 'Bao cao', rootA, { mimeType: FOLDER });
    seed(a, 'q3.txt', folder.id, { content: 'quy ba' });
    const sub = seed(a, 'Thang 9', folder.id, { mimeType: FOLDER });
    seed(a, 'tuan1.txt', sub.id, { content: 'tuan mot' });
    const body = await okDownload([f1.id, f2.id, f3.id, folder.id], a.cookie);
    expect(body.name.endsWith('.zip')).toBe(true);
    expect(body.missing).toEqual([]);
    const zip = await zipEntries(body.url);
    expect(zip.names).toEqual(['Bao cao/', 'Bao cao/Thang 9/', 'Bao cao/Thang 9/tuan1.txt', 'Bao cao/q3.txt', 'ba.txt', 'hai.txt', 'mot.txt']);
    expect(zip.read('Bao cao/Thang 9/tuan1.txt')).toBe('tuan mot');
    expect(zip.read('mot.txt')).toBe('mot');
  });

  it('SPEC-9/AC-46 một mục không đưa vào tệp nén được: tệp nén có các mục còn lại, A được báo mục bị thiếu', async () => {
    const f1 = seed(a, 'mot.txt', rootA, { content: 'mot' });
    const doc = seed(a, 'Tai lieu lon', rootA, { mimeType: DOC });
    fake.exportTooLarge.add(doc.id);
    const sheet = seed(a, 'So lieu', rootA, { mimeType: SHEET });
    const body = await okDownload([f1.id, doc.id, sheet.id], a.cookie);
    expect(body.missing).toEqual([{ id: doc.id, name: 'Tai lieu lon' }]);
    const zip = await zipEntries(body.url);
    expect(zip.names).toEqual(['So lieu.xlsx', 'mot.txt']);
  });

  it('SPEC-9/AC-47 PNG, JPEG, GIF, WebP, BMP, AVIF, PDF, TXT, CSV, Markdown xem trước được, có tên, cỡ, loại', async () => {
    const types: [string, string][] = [
      ['a.png', 'image/png'],
      ['a.jpg', 'image/jpeg'],
      ['a.gif', 'image/gif'],
      ['a.webp', 'image/webp'],
      ['a.bmp', 'image/bmp'],
      ['a.avif', 'image/avif'],
      ['a.pdf', 'application/pdf'],
      ['a.txt', 'text/plain'],
      ['a.csv', 'text/csv'],
      ['a.md', 'text/markdown'],
    ];
    for (const [name, mimeType] of types) {
      const file = seed(a, name, rootA, { mimeType, content: `noi dung ${name}` });
      const body = await preview(file.id, a.cookie);
      expect(body).toMatchObject({ name, size: `noi dung ${name}`.length, kind: mimeType });
      expect(body.previewUrl).toMatch(/^\/api\/drive\/content\//);
      const response = await content(body.previewUrl!, a.cookie);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe(mimeType);
      expect(response.headers.get('content-disposition')).toMatch(/^inline/);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await response.text()).toBe(`noi dung ${name}`);
    }
  });

  it('SPEC-9/AC-48 SVG chứa script chỉ có Tải về; TXT chứa thẻ HTML hiện nguyên thẻ dạng chữ', async () => {
    const svg = seed(a, 'logo.svg', rootA, { mimeType: 'image/svg+xml', content: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' });
    const svgPreview = await preview(svg.id, a.cookie);
    expect(svgPreview.previewUrl).toBeNull();
    expect(svgPreview.kind).toBe('image/svg+xml');
    const svgDownload = await content((await okDownload([svg.id], a.cookie)).url, a.cookie);
    expect(svgDownload.headers.get('content-type')).toBe('application/octet-stream');
    expect(svgDownload.headers.get('content-disposition')).toMatch(/^attachment/);
    expect(svgDownload.headers.get('x-content-type-options')).toBe('nosniff');
    for (const [name, mimeType] of [['a.html', 'text/html'], ['a.xhtml', 'application/xhtml+xml'], ['a.xml', 'text/xml']]) {
      expect((await preview(seed(a, name!, rootA, { mimeType: mimeType! }).id, a.cookie)).previewUrl).toBeNull();
    }
    const txt = seed(a, 'ghi-chu.txt', rootA, { mimeType: 'text/plain', content: '<b>dam</b><script>alert(1)</script>' });
    const txtPreview = await preview(txt.id, a.cookie);
    const response = await content(txtPreview.previewUrl!, a.cookie);
    expect(response.headers.get('content-type')).toBe('text/plain');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.text()).toBe('<b>dam</b><script>alert(1)</script>');
  });

  it('SPEC-9/AC-49 file loại "IMAGE/PNG; charset=x" được nhận ra là ảnh PNG', async () => {
    const file = seed(a, 'anh', rootA, { mimeType: 'IMAGE/PNG; charset=x', content: 'png' });
    const body = await preview(file.id, a.cookie);
    expect(body.kind).toBe('image/png');
    const response = await content(body.previewUrl!, a.cookie);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-disposition')).toMatch(/^inline/);
  });

  it('SPEC-9/AC-88 thư mục có một file trong Trash và một file của alias khác: tệp nén không có hai file đó', async () => {
    const folder = seed(a, 'Chung', rootA, { mimeType: FOLDER });
    seed(a, 'cua-a.txt', folder.id, { content: 'a' });
    seed(a, 'da-xoa.txt', folder.id, { content: 'x', trashed: true });
    fake.seed({ name: 'cua-b.txt', parents: [folder.id], appProperties: { owner: b.id }, content: 'b' });
    const body = await okDownload([folder.id], a.cookie);
    expect(body.name).toBe('Chung.zip');
    expect(body.missing).toEqual([]);
    expect((await zipEntries(body.url)).names).toEqual(['Chung/', 'Chung/cua-a.txt']);
  });

  it('API-10, API-12: mục của alias khác, trong Trash hay không có đều 404; quá 100 id hay rỗng là 400', async () => {
    const other = fake.seed({ name: 'cua-b.txt', parents: [rootA], appProperties: { owner: b.id }, content: 'b' });
    const trashed = seed(a, 'xoa.txt', rootA, { trashed: true });
    for (const id of [other.id, trashed.id, 'khong-co']) {
      expect((await download([id], a.cookie)).status).toBe(404);
      expect((await fetch(`${harness.baseUrl}/api/drive/items/${id}/preview`, { headers: { cookie: a.cookie } })).status).toBe(404);
    }
    expect((await download([], a.cookie)).status).toBe(400);
    expect((await download(Array.from({ length: 101 }, (_, i) => `id-${i}`), a.cookie)).status).toBe(400);
  });

  it('API-11: link của alias khác là 404, không phiên 401 (SPEC-9/AC-09), chữ ký sai 404, hết hạn 410', async () => {
    const file = seed(a, 'mot.txt', rootA, { content: 'mot' });
    const { url } = await okDownload([file.id], a.cookie);
    expect((await content(url, b.cookie)).status).toBe(404);
    expect((await content(url, null)).status).toBe(401);
    // Đổi ký tự đầu của chữ ký: ký tự cuối của base64url chỉ mang 4 bit nên đổi đuôi có thể ra cùng byte (link vẫn đúng).
    const dot = url.lastIndexOf('.');
    const tampered = `${url.slice(0, dot + 1)}${url[dot + 1] === 'A' ? 'B' : 'A'}${url.slice(dot + 2)}`;
    expect((await content(tampered, a.cookie)).status).toBe(404);
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 300_000);
    try {
      expect((await content(url, a.cookie)).status).toBe(410);
    } finally {
      spy.mockRestore();
    }
    // Mục chuyển vào Trash sau khi ký: 404.
    fake.file(file.id)!.trashed = true;
    expect((await content(url, a.cookie)).status).toBe(404);
  });
});
