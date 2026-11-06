import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { AliasDriveRootRepository } from '../../src/drive/alias-root/alias-root.repository';
import { AliasDriveRootService } from '../../src/drive/alias-root/alias-root.service';
import { DriveReadService } from '../../src/drive/drive-read.service';
import { DriveClient } from '../../src/google/drive.client';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeDrive } from '../support/fake-drive';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-10/TK-06, DSN-3/API-02, RZ-22: tìm trong Drive của alias qua HTTP thật, PostgreSQL thật và máy chủ Drive giả.
const PASSWORD = 'Aa1!aaaa';
const FOLDER = 'application/vnd.google-apps.folder';
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as { query?: Record<string, string>; status?: number; body?: Record<string, unknown> };
const searchRequest = fixture('drive-search.request.json');
const searchResponse = fixture('drive-search.response.json');

interface Alias {
  id: string;
  address: string;
  cookie: string;
}
interface Hit {
  id: string;
  name: string;
  kind: string;
  size: number | null;
  modifiedAt: string;
  starred: boolean;
  shared: boolean;
  location: { id: string; name: string }[];
}
interface SearchBody {
  items: Hit[];
  nextPageToken: string | null;
}

describe('tìm trong Drive của alias: GET /api/drive/search (PLAN-10/TK-06)', () => {
  const fake = new FakeDrive();
  let harness: Harness;
  let pool: Pool;
  let roots: AliasDriveRootService;
  let hubAddress: string;
  let a: Alias;
  let b: Alias;
  let admin: string;
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    // Harness chỉ chạy 0001 tới 0005 và 0009; bảng Drive (0042) thêm trực tiếp.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0042_drive.sql'), 'utf8'));
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null, password: PASSWORD });
    admin = await cookieOf(account.address);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    // Harness không nối Google thật: test gắn client và AliasDriveRootService trỏ tới máy chủ Drive giả.
    const client = new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
    roots = new AliasDriveRootService(new AliasDriveRootRepository(pool), client);
    Object.assign(harness.app.get(DriveReadService) as object, { client, roots });
    hubAddress = testAddress(`hub-${(sequence += 1)}-${Date.now()}`);
    fake.hubAddress = hubAddress;
    const hubId = await seedHub(pool, { address: hubAddress });
    a = await alias(hubId, 'alias-a');
    b = await alias(hubId, 'alias-b');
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
  const get = (q: string | null, cookie: string | null) =>
    fetch(`${harness.baseUrl}/api/drive/search${q === null ? '' : `?${new URLSearchParams({ q }).toString()}`}`, { headers: cookie === null ? {} : { cookie } });
  const search = async (q: string, cookie: string): Promise<SearchBody> => {
    const response = await get(q, cookie);
    expect(response.status).toBe(200);
    return (await response.json()) as SearchBody;
  };
  const seed = (owner: Alias, name: string, parent: string, extra: { folder?: boolean; modifiedTime?: string; content?: string; trashed?: boolean } = {}) =>
    fake.seed({ name, parents: [parent], appProperties: { owner: owner.id }, mimeType: extra.folder ? FOLDER : 'text/plain', content: extra.content ?? '', modifiedTime: extra.modifiedTime, trashed: extra.trashed });

  it('SPEC-9/AC-76 hợp đồng fixtures/drive-search.*: tìm "q3" ra "bao-cao-q3.pdf" ở thư mục con cấp 2 kèm vị trí; tìm "doanhthu" ra tài liệu chứa chữ', async () => {
    const root = await roots.ensure(a.id);
    const level1 = seed(a, 'Báo cáo', root, { folder: true });
    const level2 = seed(a, 'Quý 3', level1.id, { folder: true });
    const file = seed(a, 'bao-cao-q3.pdf', level2.id, { modifiedTime: '2026-11-05T03:00:00.000Z', content: 'x'.repeat(204800) });
    fake.file(file.id)!.shared = true;
    await pool.query('INSERT INTO drive_star (account_id, file_id) VALUES ($1, $2)', [a.id, file.id]);
    const doc = seed(a, 'ghi-chu.txt', root, { content: 'tổng doanhthu tháng 10' });
    seed(a, 'khac.txt', root, { content: 'không liên quan' });

    const first = await search(searchRequest.query!.q!, a.cookie);
    const expected = (searchResponse.body as unknown as SearchBody).items[0]!;
    expect(first).toEqual({
      ...(searchResponse.body as unknown as SearchBody),
      items: [{ ...expected, id: file.id, location: [{ id: root, name: 'My Drive' }, { id: level1.id, name: 'Báo cáo' }, { id: level2.id, name: 'Quý 3' }] }],
    });
    expect(Object.keys(first)).toEqual(Object.keys(searchResponse.body!));
    expect(Object.keys(first.items[0]!)).toEqual(Object.keys(expected));

    const second = await search('doanhthu', a.cookie);
    expect(second.items.map((item) => item.id)).toEqual([doc.id]);
    expect(second.items[0]!.location).toEqual([{ id: root, name: 'My Drive' }]);
  });

  it('SPEC-9/AC-77 alias B cùng hub có file chứa "doanhthu"; A tìm "doanhthu": file của B không có trong kết quả, mục trong Trash cũng không', async () => {
    const rootA = await roots.ensure(a.id);
    const rootB = await roots.ensure(b.id);
    const mine = seed(a, 'a.txt', rootA, { content: 'doanhthu A' });
    seed(a, 'cu.txt', rootA, { content: 'doanhthu cũ', trashed: true });
    const theirs = seed(b, 'b.txt', rootB, { content: 'doanhthu B' });

    const body = await search('doanhthu', a.cookie);
    expect(body.items.map((item) => item.id)).toEqual([mine.id]);
    expect(body.items.map((item) => item.id)).not.toContain(theirs.id);
  });

  it("SPEC-9/AC-78 chuỗi tìm `a' or name contains '`: tìm như văn bản thuần, không lỗi, không lộ mục khác", async () => {
    const rootA = await roots.ensure(a.id);
    const rootB = await roots.ensure(b.id);
    seed(a, 'a.txt', rootA, { content: 'nội dung' });
    seed(b, 'b.txt', rootB, { content: 'nội dung' });
    const literal = seed(a, "x a' or name contains ' y", rootA);

    const body = await search("a' or name contains '", a.cookie);
    expect(body.items.map((item) => item.id)).toEqual([literal.id]);
  });

  it('SPEC-9/R-22 q rỗng hay thiếu là 400; admin 403; không phiên 401', async () => {
    expect((await get('', a.cookie)).status).toBe(400);
    expect((await get(null, a.cookie)).status).toBe(400);
    const denied = await get('q3', admin);
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as { details?: { reason?: string } }).details?.reason).toBe('admin_has_no_mailbox');
    expect((await get('q3', null)).status).toBe(401);
  });

  it('SPEC-9/R-22 q chỉ có dấu cách là 400, không gọi Drive; q có dấu cách đầu cuối được trim', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'bao-cao-q3.pdf', root);
    fake.calls.length = 0;
    expect((await get('   ', a.cookie)).status).toBe(400);
    expect(fake.callCount('files.list')).toBe(0);
    expect((await search('  q3  ', a.cookie)).items.map((item) => item.id)).toEqual([file.id]);
  });
});
