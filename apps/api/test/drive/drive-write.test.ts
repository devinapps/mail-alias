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

// PLAN-10/TK-07, DSN-3/API-04, API-05: tạo thư mục, đổi tên, di chuyển, gắn sao qua HTTP thật, PostgreSQL thật và máy chủ Drive giả.
const PASSWORD = 'Aa1!aaaa';
const FOLDER = 'application/vnd.google-apps.folder';
type Fixture = { params?: Record<string, string>; status?: number; body?: Record<string, unknown> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const createRequest = fixture('drive-folder-create.request.json');
const createResponse = fixture('drive-folder-create.response.json');
const updateRequest = fixture('drive-item-update.request.json');
const updateResponse = fixture('drive-item-update.response.json');
const notApplied = fixture('drive-item-update.not-applied.response.json');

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

describe('ghi Drive của alias: POST /api/drive/folders, PATCH /api/drive/items/:id (PLAN-10/TK-07)', () => {
  const fake = new FakeDrive();
  let harness: Harness;
  let pool: Pool;
  let roots: AliasDriveRootService;
  let a: Alias;
  let b: Alias;
  let sequence = 0;
  // Bật thì Drive giả nhận PATCH nhưng không áp dụng (thân bị bỏ trước khi tới máy chủ), để thử SPEC-9/R-06.
  let dropUpdates = false;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0042_drive.sql'), 'utf8'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    dropUpdates = false;
    const fetchThrough: typeof fetch = (input, init) => {
      if (dropUpdates && init?.method === 'PATCH') {
        const url = new URL(String(input));
        url.searchParams.delete('addParents');
        url.searchParams.delete('removeParents');
        return fetch(url, { ...init, body: '{}' });
      }
      return fetch(input, init);
    };
    const client = new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl, fetch: fetchThrough });
    roots = new AliasDriveRootService(new AliasDriveRootRepository(pool), client);
    Object.assign(harness.app.get(DriveReadService) as object, { client, roots });
    const hubAddress = testAddress(`hub-w-${(sequence += 1)}-${Date.now()}`);
    fake.hubAddress = hubAddress;
    const hubId = await seedHub(pool, { address: hubAddress });
    a = await alias(hubId, 'alias-a');
    b = await alias(hubId, 'alias-b');
  });

  async function alias(hubId: string, label: string): Promise<Alias> {
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`${label}-${sequence}-${Date.now()}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  }
  const send = (method: string, path: string, body: unknown, who: Alias) =>
    fetch(`${harness.baseUrl}${path}`, { method, headers: { 'content-type': 'application/json', cookie: who.cookie }, body: JSON.stringify(body) });
  const createFolder = (body: unknown, who: Alias = a) => send('POST', '/api/drive/folders', body, who);
  const patch = (id: string, body: unknown, who: Alias = a) => send('PATCH', `/api/drive/items/${encodeURIComponent(id)}`, body, who);
  const list = async (query: Record<string, string>, who: Alias = a): Promise<Item[]> => {
    const response = await fetch(`${harness.baseUrl}/api/drive/items?${new URLSearchParams(query).toString()}`, { headers: { cookie: who.cookie } });
    expect(response.status).toBe(200);
    return ((await response.json()) as { items: Item[] }).items;
  };
  const seed = (owner: Alias, name: string, parent: string, extra: { folder?: boolean; content?: string } = {}) =>
    fake.seed({ name, parents: [parent], appProperties: { owner: owner.id }, mimeType: extra.folder ? FOLDER : 'application/pdf', content: extra.content ?? '' });

  it('SPEC-9/AC-61 hợp đồng fixtures/drive-folder-create.*: lưu "Untitled folder" thì thư mục hiện trong danh sách hiện tại', async () => {
    const root = await roots.ensure(a.id);
    const response = await createFolder({ ...createRequest.body, parentId: root });
    expect(response.status).toBe(createResponse.status);
    const body = (await response.json()) as { item: Item };
    const expected = (createResponse.body as { item: Item }).item;
    expect(Object.keys(body)).toEqual(Object.keys(createResponse.body!));
    expect(Object.keys(body.item)).toEqual(Object.keys(expected));
    expect({ ...body.item, id: expected.id, modifiedAt: expected.modifiedAt }).toEqual(expected);
    expect((await list({ view: 'folder', folder: root })).map((item) => item.name)).toEqual(['Untitled folder']);
  });

  it('SPEC-9/AC-05 A tạo thư mục con: thư mục mang thẻ chủ sở hữu của A; phản hồi không chứa thẻ', async () => {
    const root = await roots.ensure(a.id);
    const response = await createFolder({ parentId: root, name: 'con' });
    const text = await response.text();
    const id = (JSON.parse(text) as { item: Item }).item.id;
    expect(fake.file(id)!.appProperties).toEqual({ owner: a.id });
    expect(text).not.toContain(a.id);
    expect(text).not.toContain('appProperties');
  });

  it('SPEC-9/AC-11 tên "  báo\\ncáo   quý  " khi tạo thư mục được lưu là "báo cáo quý"', async () => {
    const root = await roots.ensure(a.id);
    const response = await createFolder({ parentId: root, name: '  báo\ncáo   quý  ' });
    expect(response.status).toBe(201);
    const item = ((await response.json()) as { item: Item }).item;
    expect(item.name).toBe('báo cáo quý');
    expect(fake.file(item.id)!.name).toBe('báo cáo quý');
  });

  it('SPEC-9/AC-12 tên tiếng Việt 300 ký tự, 501 byte UTF-8: đổi tên bị từ chối NAME_TOO_LONG, không gọi Drive ghi', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'ke-hoach', root);
    const name = 'đ'.repeat(201) + 'a'.repeat(99);
    expect([name.length, Buffer.byteLength(name, 'utf8')]).toEqual([300, 501]);
    const response = await patch(file.id, { name });
    expect(response.status).toBe(422);
    expect(((await response.json()) as { code: string }).code).toBe('NAME_TOO_LONG');
    expect(fake.callCount('files.update')).toBe(0);
    expect(fake.file(file.id)!.name).toBe('ke-hoach');
  });

  it('SPEC-9/AC-13 tên 500 byte UTF-8: đổi tên được lưu', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'ke-hoach', root);
    const name = 'đ'.repeat(200) + 'a'.repeat(100);
    expect(Buffer.byteLength(name, 'utf8')).toBe(500);
    const response = await patch(file.id, { name });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { item: Item }).item.name).toBe(name);
    expect(fake.file(file.id)!.name).toBe(name);
  });

  it('SPEC-9/AC-14 thư mục có "a/b" và một mục cũng tên "a/b": tạo thêm "a/b" được nhận, hai mục cùng tên phân biệt bằng id', async () => {
    const root = await roots.ensure(a.id);
    const first = seed(a, 'a/b', root, { folder: true });
    const response = await createFolder({ parentId: root, name: 'a/b' });
    expect(response.status).toBe(201);
    const second = ((await response.json()) as { item: Item }).item;
    expect(second.id).not.toBe(first.id);
    const items = await list({ view: 'folder', folder: root });
    expect(items.filter((item) => item.name === 'a/b').map((item) => item.id).sort()).toEqual([first.id, second.id].sort());
  });

  it('SPEC-9/AC-15 tên rỗng hoặc chỉ dấu cách khi tạo thư mục: 422 có mã NAME_EMPTY, không tạo gì', async () => {
    const root = await roots.ensure(a.id);
    fake.calls.length = 0;
    for (const name of ['', '    ']) {
      const response = await createFolder({ parentId: root, name });
      expect(response.status).toBe(422);
      expect(((await response.json()) as { code: string }).code).toBe('NAME_EMPTY');
    }
    expect(fake.callCount('files.create')).toBe(0);
  });

  it('SPEC-9/AC-16 hợp đồng fixtures/drive-item-update.not-applied: Drive trả thành công khi đổi tên nhưng đọc lại vẫn tên cũ thì 502 NOT_APPLIED', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'ten-cu.pdf', root);
    dropUpdates = true;
    const response = await patch(file.id, updateRequest.body);
    expect(response.status).toBe(notApplied.status);
    const body = (await response.json()) as Record<string, unknown>;
    expect({ code: body.code, details: body.details }).toEqual(notApplied.body);
    expect(fake.callCount('files.update')).toBe(1);
    expect(fake.file(file.id)!.name).toBe('ten-cu.pdf');
  });

  it('hợp đồng fixtures/drive-item-update.*: đổi tên trả mục đọc lại theo trường cố định', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'cu.pdf', root, { content: 'x'.repeat(204800) });
    fake.file(file.id)!.shared = true;
    await pool.query('INSERT INTO drive_star (account_id, file_id) VALUES ($1, $2)', [a.id, file.id]);
    const response = await patch(file.id, updateRequest.body);
    expect(response.status).toBe(updateResponse.status);
    const body = (await response.json()) as { item: Item };
    const expected = (updateResponse.body as { item: Item }).item;
    expect(Object.keys(body.item)).toEqual(Object.keys(expected));
    expect({ ...body.item, id: expected.id, modifiedAt: expected.modifiedAt }).toEqual(expected);
  });

  it('SPEC-9/AC-59 gắn sao 3 mục: Starred có 3 mục; bỏ sao một mục thì mục đó biến khỏi Starred', async () => {
    const root = await roots.ensure(a.id);
    const files = [seed(a, 'x1', root), seed(a, 'x2', root), seed(a, 'x3', root)];
    for (const file of files) {
      const response = await patch(file.id, { starred: true });
      expect(response.status).toBe(200);
      expect(((await response.json()) as { item: Item }).item.starred).toBe(true);
    }
    expect((await list({ view: 'starred' })).map((item) => item.id).sort()).toEqual(files.map((file) => file.id).sort());
    expect((await patch(files[1]!.id, { starred: false })).status).toBe(200);
    expect((await list({ view: 'starred' })).map((item) => item.id).sort()).toEqual([files[0]!.id, files[2]!.id].sort());
  });

  it('SPEC-9/AC-63 thư mục "A" có con "B": di chuyển "A" vào "B" bị từ chối MOVE_INTO_SELF; di chuyển file lên file khác bị từ chối NOT_A_FOLDER', async () => {
    const root = await roots.ensure(a.id);
    const folderA = seed(a, 'A', root, { folder: true });
    const folderB = seed(a, 'B', folderA.id, { folder: true });
    const intoChild = await patch(folderA.id, { parentId: folderB.id });
    expect(intoChild.status).toBe(422);
    expect(((await intoChild.json()) as { code: string }).code).toBe('MOVE_INTO_SELF');
    const intoSelf = await patch(folderA.id, { parentId: folderA.id });
    expect(((await intoSelf.json()) as { code: string }).code).toBe('MOVE_INTO_SELF');
    const one = seed(a, 'mot.pdf', root);
    const two = seed(a, 'hai.pdf', root);
    const ontoFile = await patch(one.id, { parentId: two.id });
    expect(ontoFile.status).toBe(422);
    expect(((await ontoFile.json()) as { code: string }).code).toBe('NOT_A_FOLDER');
    expect(fake.callCount('files.update')).toBe(0);
    expect(fake.file(folderA.id)!.parents).toEqual([root]);
  });

  it('SPEC-9/AC-64 file trong "Báo cáo" thả lên "Lưu trữ": file có trong "Lưu trữ", không còn trong "Báo cáo"', async () => {
    const root = await roots.ensure(a.id);
    const reports = seed(a, 'Báo cáo', root, { folder: true });
    const archive = seed(a, 'Lưu trữ', root, { folder: true });
    const file = seed(a, 'q3.pdf', reports.id);
    const response = await patch(file.id, { parentId: archive.id });
    expect(response.status).toBe(200);
    expect(fake.file(file.id)!.parents).toEqual([archive.id]);
    expect((await list({ view: 'folder', folder: archive.id })).map((item) => item.id)).toEqual([file.id]);
    expect(await list({ view: 'folder', folder: reports.id })).toEqual([]);
  });

  it('SPEC-9/AC-83 file "ke-hoach": đổi tên để trống, rồi giữ nguyên: không có gì thay đổi, không gọi Drive ghi', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'ke-hoach', root);
    for (const name of ['', '   ', 'ke-hoach']) {
      const response = await patch(file.id, { name });
      expect(response.status).toBe(200);
      expect(((await response.json()) as { item: Item }).item.name).toBe('ke-hoach');
    }
    expect(fake.callCount('files.update')).toBe(0);
  });

  it('SPEC-9/R-03 mục, cha hay đích của alias khác cùng hub: 404 như id lạ, không gọi Drive ghi', async () => {
    const rootA = await roots.ensure(a.id);
    const rootB = await roots.ensure(b.id);
    const theirs = seed(b, 'cua-b', rootB, { folder: true });
    const mine = seed(a, 'cua-a', rootA);
    fake.calls.length = 0;
    expect((await patch(theirs.id, { name: 'x' })).status).toBe(404);
    expect((await patch(theirs.id, { starred: true })).status).toBe(404);
    expect((await patch(mine.id, { parentId: theirs.id })).status).toBe(404);
    expect((await createFolder({ parentId: theirs.id, name: 'x' })).status).toBe(404);
    expect(fake.callCount('files.update') + fake.callCount('files.create')).toBe(0);
    expect((await pool.query('SELECT 1 FROM drive_star WHERE account_id = $1', [a.id])).rowCount).toBe(0);
  });
});
