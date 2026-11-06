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
import { FAKE_DRIVE_ROOT, FakeDrive } from '../support/fake-drive';
import { discoverRoutes } from '../support/routes';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-10/TK-05, DSN-3/API-01, RZ-03, RZ-04, RZ-11, RZ-17, RZ-18: liệt kê Drive của alias qua HTTP thật, PostgreSQL thật và máy chủ Drive giả.
const PASSWORD = 'Aa1!aaaa';
const FOLDER = 'application/vnd.google-apps.folder';
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as { query?: Record<string, string>; status?: number; body?: Record<string, unknown> };
const listRequest = fixture('drive-list.request.json');
const listResponse = fixture('drive-list.response.json');
const emptyResponse = fixture('drive-list.empty.response.json');

const shape = (value: unknown): unknown => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.map(shape);
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value as object).map(([key, item]) => [key, shape(item)]).sort(([a], [b]) => String(a).localeCompare(String(b))));
  return typeof value;
};

interface Alias {
  id: string;
  address: string;
  cookie: string;
}
interface Item {
  id: string;
  name: string;
  kind: string;
  size: number | null;
  modifiedAt: string;
  starred: boolean;
  shared: boolean;
}
interface ListBody {
  items: Item[];
  breadcrumb: { id: string; name: string }[];
  nextPageToken: string | null;
}

describe('liệt kê Drive của alias: GET /api/drive/items (PLAN-10/TK-05)', () => {
  const fake = new FakeDrive();
  let harness: Harness;
  let pool: Pool;
  let read: DriveReadService;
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
    read = harness.app.get(DriveReadService);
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
    Object.assign(read as object, { client, roots });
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
  const get = (path: string, cookie: string | null) => fetch(`${harness.baseUrl}${path}`, { headers: cookie === null ? {} : { cookie } });
  const list = async (query: Record<string, string>, cookie: string): Promise<ListBody> => {
    const response = await get(`/api/drive/items?${new URLSearchParams(query).toString()}`, cookie);
    expect(response.status).toBe(200);
    return (await response.json()) as ListBody;
  };
  const seed = (owner: Alias, name: string, parent: string, extra: { folder?: boolean; modifiedTime?: string; content?: string; trashed?: boolean } = {}) =>
    fake.seed({ name, parents: [parent], appProperties: { owner: owner.id }, mimeType: extra.folder ? FOLDER : 'text/plain', content: extra.content ?? '', modifiedTime: extra.modifiedTime, trashed: extra.trashed });
  const star = (owner: Alias, fileId: string, at: string) => pool.query('INSERT INTO drive_star (account_id, file_id, created_at) VALUES ($1, $2, $3)', [owner.id, fileId, at]);
  const allPages = async (query: Record<string, string>, cookie: string): Promise<{ pages: number; items: Item[] }> => {
    const items: Item[] = [];
    let pages = 0;
    let token: string | null = null;
    do {
      const body: ListBody = await list(token === null ? query : { ...query, pageToken: token }, cookie);
      pages += 1;
      items.push(...body.items);
      token = body.nextPageToken;
    } while (token !== null);
    return { pages, items };
  };

  it('SPEC-9/AC-50 hợp đồng fixtures/drive-list.*: trường, kiểu và thứ tự như fixture; thư mục rỗng trả danh sách rỗng và breadcrumb My Drive', async () => {
    const root = await roots.ensure(a.id);
    const query = { ...listRequest.query!, folder: root };

    const empty = await list(query, a.cookie);
    expect(empty).toEqual({ ...(emptyResponse.body as unknown as ListBody), breadcrumb: [{ id: root, name: 'My Drive' }] });

    const folder = seed(a, 'Báo cáo', root, { folder: true, modifiedTime: '2026-11-05T02:00:00.000Z' });
    const file = seed(a, 'bao-cao-q3.pdf', root, { modifiedTime: '2026-11-05T03:00:00.000Z', content: 'x'.repeat(204800) });
    fake.file(file.id)!.shared = true;
    await star(a, file.id, '2026-11-05T04:00:00Z');

    const body = await list(query, a.cookie);
    expect(shape(body)).toEqual(shape(listResponse.body));
    const expected = listResponse.body as unknown as ListBody;
    expect(body.items).toEqual([
      { ...expected.items[0]!, id: folder.id },
      { ...expected.items[1]!, id: file.id },
    ]);
    expect(body.breadcrumb).toEqual([{ id: root, name: 'My Drive' }]);
    expect(body.nextPageToken).toBeNull();
  });

  it('SPEC-9/AC-50 thư mục có 3 thư mục và 5 file; A mở thư mục: thư mục đứng trước, sửa mới nhất trước; có sao, tên, loại, chia sẻ, sửa lần cuối, cỡ', async () => {
    const root = await roots.ensure(a.id);
    const times = ['2026-11-01', '2026-11-08', '2026-11-03', '2026-11-07', '2026-11-02', '2026-11-06', '2026-11-04', '2026-11-05'].map((day) => `${day}T01:00:00.000Z`);
    const folders = ['F1', 'F2', 'F3'].map((name, i) => seed(a, name, root, { folder: true, modifiedTime: times[i] }));
    const files = ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt'].map((name, i) => seed(a, name, root, { modifiedTime: times[i + 3], content: 'abc' }));

    const body = await list({ view: 'folder', folder: root }, a.cookie);

    expect(body.items.map((item) => item.name)).toEqual(['F2', 'F3', 'F1', 'a.txt', 'c.txt', 'e.txt', 'd.txt', 'b.txt']);
    expect(body.items.slice(0, 3).every((item) => item.kind === 'folder' && item.size === null)).toBe(true);
    expect(body.items.slice(3).every((item) => item.kind === 'file' && item.size === 3)).toBe(true);
    for (const item of body.items) expect(Object.keys(item).sort()).toEqual(['id', 'kind', 'modifiedAt', 'name', 'shared', 'size', 'starred']);
    expect(body.items[0]!.id).toBe(folders[1]!.id);
    expect(body.items[3]!.id).toBe(files[0]!.id);
    // Không tham số folder: mở gốc của alias (My Drive).
    expect((await list({ view: 'folder' }, a.cookie)).items.map((item) => item.id)).toEqual(body.items.map((item) => item.id));
  });

  it('SPEC-9/AC-51 thư mục có "file 9" và "file 10"; A sắp theo Tên rồi bấm lại: "file 10" sau "file 9", bấm lại đảo thứ tự, thư mục vẫn đứng trước', async () => {
    const root = await roots.ensure(a.id);
    seed(a, 'file 10', root);
    seed(a, 'file 9', root);
    seed(a, 'Zeta', root, { folder: true });

    const asc = await list({ view: 'folder', folder: root, sort: 'name', order: 'asc' }, a.cookie);
    const desc = await list({ view: 'folder', folder: root, sort: 'name', order: 'desc' }, a.cookie);

    expect(asc.items.map((item) => item.name)).toEqual(['Zeta', 'file 9', 'file 10']);
    expect(desc.items.map((item) => item.name)).toEqual(['Zeta', 'file 10', 'file 9']);
    // DSN-3/RZ-17: sắp ở server bằng orderBy của Drive, tên dùng name_natural.
    const orders = fake.calls.filter((call) => call.operation === 'files.list').map((call) => call.query.orderBy);
    expect(orders).toEqual(expect.arrayContaining(['folder,name_natural', 'folder,name_natural desc']));
  });

  it('SPEC-9/R-17 sắp theo Cỡ rồi bấm lại: lớn nhất trước, bấm lại đảo thứ tự, thư mục vẫn đứng trước', async () => {
    const root = await roots.ensure(a.id);
    seed(a, 'vua.txt', root, { content: 'x'.repeat(20) });
    seed(a, 'nho.txt', root, { content: 'x' });
    seed(a, 'lon.txt', root, { content: 'x'.repeat(300) });
    seed(a, 'Thu muc', root, { folder: true });

    const first = await list({ view: 'folder', folder: root, sort: 'size' }, a.cookie);
    const second = await list({ view: 'folder', folder: root, sort: 'size', order: 'asc' }, a.cookie);

    expect(first.items.map((item) => item.name)).toEqual(['Thu muc', 'lon.txt', 'vua.txt', 'nho.txt']);
    expect(second.items.map((item) => item.name)).toEqual(['Thu muc', 'nho.txt', 'vua.txt', 'lon.txt']);
    const orders = fake.calls.filter((call) => call.operation === 'files.list').map((call) => call.query.orderBy);
    expect(orders).toEqual(expect.arrayContaining(['folder,quotaBytesUsed desc', 'folder,quotaBytesUsed']));
  });

  it('SPEC-9/AC-52thư mục có 250 mục; A cuộn tới cuối: đủ 250 mục qua các trang 100, thứ tự giữ nguyên, có mục thứ 250', async () => {
    const root = await roots.ensure(a.id);
    const seeded = Array.from({ length: 250 }, (_, i) => seed(a, `file ${i + 1}`, root));

    const { pages, items } = await allPages({ view: 'folder', folder: root, sort: 'name', order: 'asc' }, a.cookie);

    expect(pages).toBe(3);
    expect(items).toHaveLength(250);
    expect(items.map((item) => item.name)).toEqual(seeded.map((file) => file.name));
    expect(items[249]!.name).toBe('file 250');
    const first = await list({ view: 'folder', folder: root, sort: 'name', order: 'asc' }, a.cookie);
    expect(first.items).toHaveLength(100);
    expect(first.nextPageToken).not.toBeNull();
  });

  it('SPEC-9/AC-53 thư mục sâu 6 cấp; A mở thư mục cấp 6: breadcrumb bắt đầu My Drive, cuối là thư mục hiện tại, đủ mọi thư mục trên đường dẫn', async () => {
    const root = await roots.ensure(a.id);
    const levels: string[] = [];
    let parent = root;
    for (let i = 1; i <= 6; i += 1) {
      parent = seed(a, `cap ${i}`, parent, { folder: true }).id;
      levels.push(parent);
    }

    const body = await list({ view: 'folder', folder: levels[5]! }, a.cookie);

    expect(body.breadcrumb).toEqual([{ id: root, name: 'My Drive' }, ...levels.map((id, i) => ({ id, name: `cap ${i + 1}` }))]);
  });

  it('SPEC-9/AC-89 đường dẫn 4 cấp và 5 cấp; A mở cấp 4 rồi cấp 5: API trả đủ đường dẫn, web thu phần giữa khi sâu hơn 4 cấp', async () => {
    const root = await roots.ensure(a.id);
    const levels: string[] = [];
    let parent = root;
    for (let i = 1; i <= 5; i += 1) {
      parent = seed(a, `cap ${i}`, parent, { folder: true }).id;
      levels.push(parent);
    }

    const four = await list({ view: 'folder', folder: levels[3]! }, a.cookie);
    const five = await list({ view: 'folder', folder: levels[4]! }, a.cookie);

    expect(four.breadcrumb.map((crumb) => crumb.name)).toEqual(['My Drive', 'cap 1', 'cap 2', 'cap 3', 'cap 4']);
    expect(five.breadcrumb.map((crumb) => crumb.name)).toEqual(['My Drive', 'cap 1', 'cap 2', 'cap 3', 'cap 4', 'cap 5']);
  });

  it('SPEC-9/AC-57 thư mục đã bị xóa; A mở link tới thư mục đó: 404 (web báo và về My Drive)', async () => {
    const root = await roots.ensure(a.id);
    const gone = seed(a, 'Đã xóa', root, { folder: true });
    const trashed = seed(a, 'Trong Trash', root, { folder: true, trashed: true });
    await fetch(`${fake.baseUrl}/drive/v3/files/${gone.id}`, { method: 'DELETE', headers: { authorization: 'Bearer t' } });
    expect(fake.file(gone.id)).toBeUndefined();

    for (const id of [gone.id, trashed.id]) {
      const response = await get(`/api/drive/items?view=folder&folder=${id}`, a.cookie);
      expect(response.status, id).toBe(404);
      expect(((await response.json()) as { code: string }).code).toBe('NOT_FOUND');
    }
  });

  it('SPEC-9/AC-58 file mới tải vào thư mục con cấp 3; A mở Recent: file đứng đầu, thư mục không được xếp trước, không có mục trong Trash', async () => {
    const root = await roots.ensure(a.id);
    const one = seed(a, 'cap 1', root, { folder: true, modifiedTime: '2026-11-01T00:00:00.000Z' });
    const two = seed(a, 'cap 2', one.id, { folder: true, modifiedTime: '2026-11-02T00:00:00.000Z' });
    const three = seed(a, 'cap 3', two.id, { folder: true, modifiedTime: '2026-11-04T00:00:00.000Z' });
    const old = seed(a, 'cu.txt', root, { modifiedTime: '2026-11-03T00:00:00.000Z' });
    seed(a, 'rac.txt', root, { modifiedTime: '2026-11-06T00:00:00.000Z', trashed: true });
    const fresh = seed(a, 'moi.txt', three.id, { modifiedTime: '2026-11-05T00:00:00.000Z' });

    const body = await list({ view: 'recent' }, a.cookie);

    expect(body.items.map((item) => item.id)).toEqual([fresh.id, three.id, old.id, two.id, one.id]);
    expect(body.items.map((item) => item.id)).not.toContain(root);
  });

  it('SPEC-9/AC-07 file của alias B cùng hub, gắn sao, nằm trong cùng thư mục với A; A mở thư mục, Recent, Starred, Trash: file của B không có ở đâu', async () => {
    const root = await roots.ensure(a.id);
    await roots.ensure(b.id);
    const mine = seed(a, 'cua-a.txt', root);
    const foreign = seed(b, 'cua-b.txt', root);
    const foreignTrashed = seed(b, 'rac-b.txt', root, { trashed: true });
    await star(b, foreign.id, '2026-11-05T00:00:00Z');
    await star(a, mine.id, '2026-11-05T00:00:00Z');
    // Dòng sao của A trỏ nhầm tới mục của B: không hiện và bị xóa (DSN-3/RZ-18).
    await star(a, foreign.id, '2026-11-06T00:00:00Z');

    const views = {
      folder: await list({ view: 'folder', folder: root }, a.cookie),
      recent: await list({ view: 'recent' }, a.cookie),
      starred: await list({ view: 'starred' }, a.cookie),
      trash: await list({ view: 'trash' }, a.cookie),
    };

    for (const [view, body] of Object.entries(views)) {
      const ids = body.items.map((item) => item.id);
      expect(ids, view).not.toContain(foreign.id);
      expect(ids, view).not.toContain(foreignTrashed.id);
    }
    expect(views.folder.items.map((item) => item.id)).toEqual([mine.id]);
    expect(views.starred.items.map((item) => ({ id: item.id, starred: item.starred }))).toEqual([{ id: mine.id, starred: true }]);
    expect((await pool.query('SELECT file_id FROM drive_star WHERE account_id = $1', [a.id])).rows).toEqual([{ file_id: mine.id }]);
    // DSN-3/RZ-03: mọi files.list mang điều kiện thẻ của A.
    const lists = fake.calls.filter((call) => call.operation === 'files.list');
    expect(lists.filter((call) => call.query.q?.includes("appProperties has { key='owner' and value='") !== true)).toEqual([]);
  });

  it('SPEC-9/AC-07 Trash chỉ liệt kê mục A tự chuyển vào Trash; mục trong Trash không hiện ở thư mục, Recent hay Starred', async () => {
    const root = await roots.ensure(a.id);
    const folder = seed(a, 'thu-muc', root, { folder: true });
    const child = seed(a, 'con.txt', folder.id);
    const file = seed(a, 'file.txt', root);
    await fetch(`${fake.baseUrl}/drive/v3/files/${folder.id}`, { method: 'PATCH', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    await star(a, child.id, '2026-11-05T00:00:00Z');

    const trash = await list({ view: 'trash' }, a.cookie);
    expect(trash.items.map((item) => item.id)).toEqual([folder.id]);
    expect((await list({ view: 'folder', folder: root }, a.cookie)).items.map((item) => item.id)).toEqual([file.id]);
    expect((await list({ view: 'recent' }, a.cookie)).items.map((item) => item.id)).toEqual([file.id]);
    expect((await list({ view: 'starred' }, a.cookie)).items).toEqual([]);
  });

  it('SPEC-9/AC-08 id thư mục gốc của hub và id thư mục của B; A liệt kê: trả "not found" như id không tồn tại', async () => {
    await roots.ensure(a.id);
    const bRoot = await roots.ensure(b.id);
    const bFolder = seed(b, 'thu-muc-b', bRoot, { folder: true });

    const bodies: unknown[] = [];
    for (const id of [FAKE_DRIVE_ROOT, bRoot, bFolder.id, 'khongtontai123']) {
      const response = await get(`/api/drive/items?view=folder&folder=${id}`, a.cookie);
      expect(response.status, id).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe('NOT_FOUND');
      expect(body.details).toBeUndefined();
      bodies.push(Object.keys(body).sort());
    }
    expect(new Set(bodies.map((keys) => JSON.stringify(keys))).size).toBe(1);
    // B vẫn mở được thư mục của mình: 404 của A không do thư mục hỏng.
    expect((await get(`/api/drive/items?view=folder&folder=${bFolder.id}`, b.cookie)).status).toBe(200);
  });

  it('SPEC-9/AC-09 admin đã đăng nhập; admin gọi API Drive của alias: bị từ chối, không chạm Google; không phiên thì 401', async () => {
    for (const view of ['folder', 'recent', 'starred', 'trash']) {
      const response = await get(`/api/drive/items?view=${view}`, admin);
      expect(response.status, view).toBe(403);
      expect(((await response.json()) as { details?: { reason?: string } }).details?.reason).toBe('admin_has_no_mailbox');
      expect((await get(`/api/drive/items?view=${view}`, null)).status).toBe(401);
    }
    const routes = discoverRoutes(harness.app).filter((route) => route.path.startsWith('/api/drive'));
    expect(routes.map((route) => `${route.method} ${route.path}`)).toContain('GET /api/drive/items');
    expect(routes.filter((route) => route.public || route.roles?.length !== 1 || route.roles[0] !== 'alias')).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it('SPEC-9/AC-10 file của A; A mở danh sách: chỉ trường cố định, sửa lần cuối theo múi giờ công ty, phản hồi không chứa địa chỉ hub', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'q3.pdf', root, { modifiedTime: '2026-11-05T20:30:00.000Z' });
    await star(a, file.id, '2026-11-05T00:00:00Z');

    for (const query of [{ view: 'folder', folder: root }, { view: 'recent' }, { view: 'starred' }]) {
      const response = await get(`/api/drive/items?${new URLSearchParams(query).toString()}`, a.cookie);
      const text = await response.text();
      expect(response.status).toBe(200);
      expect(text.toLowerCase()).not.toContain(hubAddress.toLowerCase());
      for (const word of ['owners', 'lastModifyingUser', 'sharingUser', 'appProperties', 'permissions']) expect(text).not.toContain(word);
      const body = JSON.parse(text) as ListBody;
      expect(body.items).toEqual([{ id: file.id, name: 'q3.pdf', kind: 'file', size: 0, modifiedAt: '2026-11-06T03:30:00+07:00', starred: true, shared: false }]);
    }
  });

  it('SPEC-9/AC-82 view tên "khac"; A gọi danh sách view "khac": bị từ chối, không trả danh sách của view nào', async () => {
    await roots.ensure(a.id);
    const before = fake.callCount('files.list');
    for (const query of ['view=khac', '', 'view=folder&sort=owners', 'view=folder&order=up']) {
      const response = await get(`/api/drive/items?${query}`, a.cookie);
      expect(response.status, query).toBe(400);
      expect(((await response.json()) as Record<string, unknown>).items).toBeUndefined();
    }
    expect(fake.callCount('files.list')).toBe(before);
  });
});
