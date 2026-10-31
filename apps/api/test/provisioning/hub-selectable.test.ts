import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectoryClient } from '../../src/google/directory.client';
import { ProvisioningModule } from '../../src/provisioning/provisioning.module';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-08, DSN-1/API-38, DSN-1/API-39, DSN-1/RZ-32, DSN-1/RZ-33: danh sách hub và ô chọn hub; tải đọc từ Google (máy chủ giả, HTTP thật),
// Postgres thật, không đọc hub.stored_load. ProvisioningModule chưa nối vào AppModule (TK-51) nên test tự nối cùng DirectoryClient.
const PASSWORD = 'Aa1!aaaa';
const DIRECTORY_ADMIN = testAddress('dir-admin');

interface HubItem {
  id: string;
  address: string;
  state: string;
  retiring: boolean;
  capacity: number;
  load_google: number;
  stored_load: number;
  unreachable_since: string | null;
}
interface Selectable {
  items: { id: string; address: string; load: number; capacity: number }[];
  default_hub_id: string | null;
}

describe('danh sách hub và ô chọn hub (DSN-1/API-38, DSN-1/API-39)', () => {
  const fake = new FakeGoogle();
  let harness: Harness;
  let pool: Pool;
  let adminCookie: string;

  beforeAll(async () => {
    await fake.start();
    const directory = new DirectoryClient({ getAccessToken: async () => 'test-token' }, { directoryAdmin: DIRECTORY_ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    @Global()
    @Module({ providers: [{ provide: DirectoryClient, useValue: directory }], exports: [DirectoryClient] })
    class TestGoogleModule {}
    harness = await startHarness([TestGoogleModule, ProvisioningModule]);
    pool = harness.pool;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    for (const table of ['slot_reservation', 'login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    adminCookie = await login((await seedAccount(pool, { role: 'admin', hubId: null })).account.address);
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const get = (path: string, cookie: string | null = adminCookie) => fetch(`${harness.baseUrl}/api/admin/hubs${path}`, { headers: cookie === null ? {} : { cookie } });
  const selectable = async (): Promise<Selectable> => {
    const response = await get('/selectable');
    expect(response.status).toBe(200);
    return (await response.json()) as Selectable;
  };

  // Hub trong DB (created_at tường minh để thứ tự thêm không phụ thuộc thứ tự INSERT) và hub trên Google với `load` địa chỉ chuyển về hub:
  // chia đôi giữa group có hub là thành viên và plain alias, đúng hai nguồn của tải Google (RZ-33).
  async function addHub(name: string, load: number, fields: Record<string, unknown> = {}): Promise<{ id: string; address: string; addresses: string[] }> {
    const address = testAddress(name);
    const id = await seedHub(pool, { address, ...fields });
    fake.addUser(address);
    const addresses: string[] = [];
    for (let index = 0; index < load; index += 1) {
      const target = testAddress(`${name}-x${index}`);
      addresses.push(target);
      if (index % 2 === 0) fake.addGroup(target, { members: [address] });
      else fake.addUserAlias(address, target);
    }
    return { id, address, addresses };
  }

  it('SPEC-2/AC-38 hub-A enabled 29/30, hub-B enabled 8/30, hub-C enabled 30/30, hub-D disabled: ô chọn chỉ có hub-A (29/30) và hub-B (8/30), mặc định hub-B', async () => {
    const hubA = await addHub('hub-a', 29);
    const hubB = await addHub('hub-b', 8);
    await addHub('hub-c', 30);
    await addHub('hub-d', 3, { state: 'disabled' });

    const body = await selectable();

    expect(body.items).toEqual(
      expect.arrayContaining([
        { id: hubA.id, address: hubA.address, load: 29, capacity: 30 },
        { id: hubB.id, address: hubB.address, load: 8, capacity: 30 },
      ]),
    );
    expect(body.items).toHaveLength(2);
    expect(body.default_hub_id).toBe(hubB.id);
  });

  it('SPEC-2/AC-41 app lưu tải hub-1 là 28, Google chuyển 30 địa chỉ về hub-1: hub-1 không có trong ô chọn', async () => {
    const hub1 = await addHub('hub-1', 30, { stored_load: 28 });
    const hub2 = await addHub('hub-2', 5);

    const body = await selectable();

    expect(body.items.map((item) => item.id)).toEqual([hub2.id]);
    expect(body.items.map((item) => item.id)).not.toContain(hub1.id);
    expect(body.default_hub_id).toBe(hub2.id);
  });

  it('SPEC-2/AC-100 hub-A enabled 8/30 thêm trước, hub-B enabled 8/30 thêm sau: ô chọn mặc định hub-A', async () => {
    // INSERT hub-B trước để thứ tự chèn không trùng thứ tự thêm; created_at mới là mốc.
    const hubB = await addHub('hub-b', 8, { created_at: '2026-02-01T00:00:00Z' });
    const hubA = await addHub('hub-a', 8, { created_at: '2026-01-01T00:00:00Z' });

    const body = await selectable();

    expect(body.items.map((item) => item.id).sort()).toEqual([hubA.id, hubB.id].sort());
    expect(body.default_hub_id).toBe(hubA.id);
  });

  it('SPEC-2/R-11 hub disabled không có trong ô chọn và không bị hỏi Google', async () => {
    const enabled = await addHub('hub-on', 4);
    await addHub('hub-off', 0, { state: 'disabled' });

    const body = await selectable();

    expect(body.items.map((item) => item.id)).toEqual([enabled.id]);
    expect(fake.callCount('groups.list')).toBe(1);
  });

  it('SPEC-2/R-11 hub mang cờ retiring không có trong ô chọn dù còn nhiều chỗ', async () => {
    const normal = await addHub('hub-normal', 20);
    await addHub('hub-retiring', 1, { retiring: true });

    const body = await selectable();

    expect(body.items.map((item) => item.id)).toEqual([normal.id]);
    expect(body.default_hub_id).toBe(normal.id);
  });

  it('SPEC-2/R-11 hub đầy chỗ theo sức chứa đã sửa (tải 12, sức chứa 12) không có trong ô chọn, sức chứa 13 thì có', async () => {
    const full = await addHub('hub-full', 12, { capacity: 12 });
    const room = await addHub('hub-room', 12, { capacity: 13 });

    const body = await selectable();

    expect(body.items).toEqual([{ id: room.id, address: room.address, load: 12, capacity: 13 }]);
    expect(body.items.map((item) => item.id)).not.toContain(full.id);
  });

  it('SPEC-2/R-11 mọi hub đầy thì ô chọn rỗng và không có hub mặc định', async () => {
    await addHub('hub-1', 30);
    await addHub('hub-2', 30);

    expect(await selectable()).toEqual({ items: [], default_hub_id: null });
  });

  it('SPEC-2/R-12 tải đọc từ Google chứ không từ stored_load: stored_load sai ở cả hai chiều vẫn cho kết quả đúng', async () => {
    const wrongLow = await addHub('hub-low', 30, { stored_load: 0 });
    const wrongHigh = await addHub('hub-high', 2, { stored_load: 30 });

    const body = await selectable();

    expect(body.items).toEqual([{ id: wrongHigh.id, address: wrongHigh.address, load: 2, capacity: 30 }]);
    expect(body.default_hub_id).toBe(wrongHigh.id);
    expect(body.items.map((item) => item.id)).not.toContain(wrongLow.id);
    expect(fake.callCount('groups.list')).toBe(2);
    expect(fake.callCount('users.aliases.list')).toBe(2);
  });

  it('SPEC-2/R-12 tải Google là group có hub là thành viên cộng plain alias của hub, mỗi địa chỉ một lần', async () => {
    const hub = await addHub('hub-mix', 0);
    fake.addGroup(testAddress('g-1'), { members: [hub.address] });
    fake.addGroup(testAddress('g-2'), { members: [hub.address] });
    fake.addGroup(testAddress('g-other'), { members: [testAddress('someone-else')] });
    fake.addUserAlias(hub.address, testAddress('p-1'));

    const body = await selectable();

    expect(body.items).toEqual([{ id: hub.id, address: hub.address, load: 3, capacity: 30 }]);
  });

  it('DSN-1/RZ-32 chỗ giữ của account khác trên hub tính vào tải: 29 trên Google cộng 1 chỗ giữ create thì hub đầy', async () => {
    const hub = await addHub('hub-held', 29);
    const other = await addHub('hub-other', 10);
    const holder = (await seedAccount(pool, { hubId: hub.id, state: 'setup_incomplete' })).account;
    await pool.query(`INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'create')`, [hub.id, holder.id]);

    const body = await selectable();

    expect(body.items.map((item) => item.id)).toEqual([other.id]);
  });

  it('DSN-1/RZ-32 move_source của địa chỉ còn trong tải Google không cộng lần hai, move_source của địa chỉ đã rời tải Google vẫn là một chỗ đã dùng', async () => {
    const hub = await addHub('hub-move', 29);
    const staying = (await seedAccount(pool, { hubId: hub.id, address: hub.addresses[0]! })).account;
    await pool.query(`INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'move_source')`, [hub.id, staying.id]);

    expect((await selectable()).items).toEqual([{ id: hub.id, address: hub.address, load: 29, capacity: 30 }]);

    const gone = (await seedAccount(pool, { hubId: hub.id })).account;
    await pool.query(`INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'move_source')`, [hub.id, gone.id]);

    expect((await selectable()).items).toEqual([]);
  });

  it('DSN-1/API-38 danh sách hub nêu mọi hub kể cả disabled và retiring, tải Google và stored_load riêng nhau, theo thứ tự thêm', async () => {
    const unreachable = '2026-03-01T00:00:00.000Z';
    const second = await addHub('hub-2', 7, { stored_load: 3, retiring: true, capacity: 20, created_at: '2026-02-01T00:00:00Z' });
    const first = await addHub('hub-1', 9, { stored_load: 12, created_at: '2026-01-01T00:00:00Z', unreachable_since: unreachable });
    const off = await addHub('hub-3', 0, { state: 'disabled', created_at: '2026-03-01T00:00:00Z' });

    const response = await get('');

    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: HubItem[] };
    expect(Object.keys(body)).toEqual(['items']);
    expect(body.items).toEqual([
      { id: first.id, address: first.address, state: 'enabled', retiring: false, capacity: 30, load_google: 9, stored_load: 12, unreachable_since: unreachable },
      { id: second.id, address: second.address, state: 'enabled', retiring: true, capacity: 20, load_google: 7, stored_load: 3, unreachable_since: null },
      { id: off.id, address: off.address, state: 'disabled', retiring: false, capacity: 30, load_google: 0, stored_load: 0, unreachable_since: null },
    ]);
  });

  it('DSN-1/API-38 DSN-1/API-39 phiên alias nhận 403, không có phiên nhận 401 và Google không bị hỏi', async () => {
    const hub = await addHub('hub-1', 3);
    const aliasCookie = await login((await seedAccount(pool, { role: 'alias', hubId: hub.id })).account.address);

    for (const path of ['', '/selectable']) {
      expect((await get(path, aliasCookie)).status).toBe(403);
      expect((await get(path, null)).status).toBe(401);
    }
    expect(fake.callCount()).toBe(0);
  });
});
