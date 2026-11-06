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

// PLAN-10/TK-08, DSN-3/API-06, API-07: chuyển vào Trash, khôi phục, xóa vĩnh viễn qua HTTP thật, PostgreSQL thật và máy chủ Drive giả.
const PASSWORD = 'Aa1!aaaa';
const FOLDER = 'application/vnd.google-apps.folder';
type Fixture = { params?: Record<string, string>; status?: number; body?: Record<string, unknown> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const trashRequest = fixture('drive-trash.request.json');
const trashResponse = fixture('drive-trash.response.json');
const deleteRequest = fixture('drive-delete.request.json');
const deleteResponse = fixture('drive-delete.response.json');
type Outcome = { done: string[]; failed: { id: string; code: string }[]; restoredToRoot: string[] };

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

describe('Trash và xóa vĩnh viễn: POST /api/drive/items/trash, restore, delete-forever (PLAN-10/TK-08)', () => {
  const fake = new FakeDrive();
  let harness: Harness;
  let pool: Pool;
  let roots: AliasDriveRootService;
  let a: Alias;
  let b: Alias;
  let sequence = 0;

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
    const client = new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl, fetch: (input, init) => fetch(input, init) });
    roots = new AliasDriveRootService(new AliasDriveRootRepository(pool), client);
    Object.assign(harness.app.get(DriveReadService) as object, { client, roots });
    const hubAddress = testAddress(`hub-t-${(sequence += 1)}-${Date.now()}`);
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
  const call = async (action: 'trash' | 'restore' | 'delete-forever', ids: string[], who: Alias = a) => {
    const response = await send('POST', `/api/drive/items/${action}`, { ids }, who);
    expect(response.status).toBe(200);
    return (await response.json()) as Outcome;
  };
  const get = (path: string, who: Alias = a) => fetch(`${harness.baseUrl}${path}`, { headers: { cookie: who.cookie } });
  const patch = (id: string, body: unknown, who: Alias = a) => send('PATCH', `/api/drive/items/${encodeURIComponent(id)}`, body, who);
  const list = async (query: Record<string, string>, who: Alias = a): Promise<Item[]> => {
    const response = await fetch(`${harness.baseUrl}/api/drive/items?${new URLSearchParams(query).toString()}`, { headers: { cookie: who.cookie } });
    expect(response.status).toBe(200);
    return ((await response.json()) as { items: Item[] }).items;
  };
  const seed = (owner: Alias, name: string, parent: string, extra: { folder?: boolean; content?: string } = {}) =>
    fake.seed({ name, parents: [parent], appProperties: { owner: owner.id }, mimeType: extra.folder ? FOLDER : 'application/pdf', content: extra.content ?? '' });

  it('hợp đồng fixtures/drive-trash.*, drive-delete.*: phản hồi đúng khóa và hình dạng', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'q3.pdf', root);
    const swap = (ids: string[]) => ids.map((id) => (id === 'fil_q3' ? file.id : id));
    const trashed = await send('POST', '/api/drive/items/trash', { ids: swap((trashRequest.body as { ids: string[] }).ids) }, a);
    expect(trashed.status).toBe(trashResponse.status);
    expect(await trashed.json()).toEqual({ ...trashResponse.body, done: swap((trashResponse.body as Outcome).done) });
    const deleted = await send('POST', '/api/drive/items/delete-forever', { ids: swap((deleteRequest.body as { ids: string[] }).ids) }, a);
    expect(deleted.status).toBe(deleteResponse.status);
    expect(await deleted.json()).toEqual({ done: swap((deleteResponse.body as { done: string[] }).done) });
  });

  it('SPEC-9/AC-28 mục trong My Drive chuyển vào Trash: biến khỏi My Drive, Recent, Starred và kết quả tìm; nằm trong Trash', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'bao-gia.pdf', root);
    await pool.query('INSERT INTO drive_star (account_id, file_id) VALUES ($1, $2)', [a.id, file.id]);
    expect(await call('trash', [file.id])).toEqual({ done: [file.id], failed: [], restoredToRoot: [] });
    expect(fake.file(file.id)!.trashed).toBe(true);
    expect(fake.file(file.id)!.appProperties).toEqual({ owner: a.id, trashedFrom: root });
    expect(await list({ view: 'folder', folder: root })).toEqual([]);
    expect(await list({ view: 'recent' })).toEqual([]);
    expect(await list({ view: 'starred' })).toEqual([]);
    const search = await get('/api/drive/search?q=bao-gia');
    expect(((await search.json()) as { items: Item[] }).items).toEqual([]);
    expect((await list({ view: 'trash' })).map((item) => item.id)).toEqual([file.id]);
  });

  it('SPEC-9/AC-28 thư mục có hậu duệ không mang thẻ của A: từ chối FOREIGN_DESCENDANT, không đụng gì', async () => {
    const root = await roots.ensure(a.id);
    const folder = seed(a, 'chung', root, { folder: true });
    const foreign = fake.seed({ name: 'cua-b', parents: [folder.id], appProperties: { owner: b.id }, mimeType: 'application/pdf', content: '' });
    expect(await call('trash', [folder.id])).toEqual({ done: [], failed: [{ id: folder.id, code: 'FOREIGN_DESCENDANT' }], restoredToRoot: [] });
    expect(fake.file(folder.id)!.trashed).toBe(false);
    expect(fake.file(foreign.id)!.trashed).toBe(false);
  });

  it('SPEC-9/AC-29 mục trong Trash đến từ thư mục "Báo cáo": khôi phục thì về lại "Báo cáo"', async () => {
    const root = await roots.ensure(a.id);
    const reports = seed(a, 'Báo cáo', root, { folder: true });
    const file = seed(a, 'q3.pdf', reports.id);
    await call('trash', [file.id]);
    expect(await call('restore', [file.id])).toEqual({ done: [file.id], failed: [], restoredToRoot: [] });
    expect(fake.file(file.id)!.trashed).toBe(false);
    expect(fake.file(file.id)!.appProperties).toEqual({ owner: a.id });
    expect((await list({ view: 'folder', folder: reports.id })).map((item) => item.id)).toEqual([file.id]);
    expect(await list({ view: 'trash' })).toEqual([]);
  });

  it('SPEC-9/AC-30 mục trong Trash: đổi tên, tải về trả "not found"', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'q3.pdf', root, { content: 'x' });
    await call('trash', [file.id]);
    fake.calls.length = 0;
    const rename = await send('PATCH', `/api/drive/items/${file.id}`, { name: 'moi.pdf' }, a);
    expect(rename.status).toBe(404);
    const download = await send('POST', '/api/drive/downloads', { ids: [file.id] }, a);
    expect(download.status).toBe(404);
    expect(fake.callCount('files.update')).toBe(0);
    expect(fake.file(file.id)!.name).toBe('q3.pdf');
  });

  it('SPEC-9/AC-31 mục trong Trash: mở (xem trước file, mở thư mục) không được, trả "not found"', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'ghi-chu.pdf', root, { content: 'x' });
    const folder = seed(a, 'Cũ', root, { folder: true });
    await call('trash', [file.id, folder.id]);
    expect((await get(`/api/drive/items/${file.id}/preview`)).status).toBe(404);
    expect((await get(`/api/drive/items?view=folder&folder=${folder.id}`)).status).toBe(404);
  });

  it('SPEC-9/AC-32 "hop-dong.pdf" trong Trash, xóa vĩnh viễn: không còn trong Trash, mọi lệnh trên id đó trả "not found"', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'hop-dong.pdf', root);
    await call('trash', [file.id]);
    expect(await call('delete-forever', [file.id])).toEqual({ done: [file.id] });
    expect(fake.file(file.id)).toBeUndefined();
    expect(await list({ view: 'trash' })).toEqual([]);
    expect((await call('restore', [file.id])).failed).toEqual([{ id: file.id, code: 'NOT_FOUND' }]);
    expect((await call('trash', [file.id])).failed).toEqual([{ id: file.id, code: 'NOT_FOUND' }]);
    expect((await send('PATCH', `/api/drive/items/${file.id}`, { name: 'x' }, a)).status).toBe(404);
  });

  it('SPEC-9/AC-32 mục chưa ở Trash: xóa vĩnh viễn từ chối NOT_IN_TRASH, mục còn nguyên', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'hop-dong.pdf', root);
    const response = await send('POST', '/api/drive/items/delete-forever', { ids: [file.id] }, a);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ done: [], failed: [{ id: file.id, code: 'NOT_IN_TRASH' }] });
    expect(fake.callCount('files.delete')).toBe(0);
    expect(fake.file(file.id)).toBeDefined();
  });

  it('SPEC-9/AC-33 mục đã bị xóa: xóa vĩnh viễn lần nữa trả thành công', async () => {
    const root = await roots.ensure(a.id);
    const file = seed(a, 'cu.pdf', root);
    await call('trash', [file.id]);
    await call('delete-forever', [file.id]);
    expect(await call('delete-forever', [file.id])).toEqual({ done: [file.id] });
  });

  it('SPEC-9/AC-93 file của alias B cùng hub và id chưa từng tồn tại: xóa vĩnh viễn cả hai báo thành công; file của B còn nguyên', async () => {
    const rootB = await roots.ensure(b.id);
    await roots.ensure(a.id);
    const theirs = fake.seed({ name: 'cua-b.pdf', parents: [rootB], appProperties: { owner: b.id }, mimeType: 'application/pdf', content: '', trashed: true });
    fake.calls.length = 0;
    expect(await call('delete-forever', [theirs.id, 'khong-ton-tai'])).toEqual({ done: [theirs.id, 'khong-ton-tai'] });
    expect(fake.callCount('files.delete')).toBe(0);
    expect(fake.file(theirs.id)).toBeDefined();
  });

  it('SPEC-9/AC-94 file trong Trash, thư mục cũ "Báo cáo" cũng ở Trash: khôi phục file thì về My Drive và được báo trong restoredToRoot', async () => {
    const root = await roots.ensure(a.id);
    const reports = seed(a, 'Báo cáo', root, { folder: true });
    const file = seed(a, 'q3.pdf', reports.id);
    await call('trash', [file.id]);
    await call('trash', [reports.id]);
    expect(await call('restore', [file.id])).toEqual({ done: [file.id], failed: [], restoredToRoot: [file.id] });
    expect(fake.file(file.id)!.parents).toEqual([root]);
    expect(fake.file(file.id)!.trashed).toBe(false);
    expect((await list({ view: 'folder', folder: root })).map((item) => item.id)).toEqual([file.id]);
  });

  it('SPEC-9/R-03 mục của alias khác: chuyển vào Trash báo NOT_FOUND từng id, không đụng mục', async () => {
    const rootB = await roots.ensure(b.id);
    await roots.ensure(a.id);
    const theirs = seed(b, 'cua-b.pdf', rootB);
    expect(await call('trash', [theirs.id])).toEqual({ done: [], failed: [{ id: theirs.id, code: 'NOT_FOUND' }], restoredToRoot: [] });
    expect(fake.file(theirs.id)!.trashed).toBe(false);
  });
});

