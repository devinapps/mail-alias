import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';

interface ListItem {
  id: string;
  address: string;
  display_name: string;
  hub: { id: string; address: string } | null;
  role: string;
  state: string;
}

describe('danh sách tài khoản của admin (DSN-1/API-30, DSN-1/RZ-22, SPEC-2/R-01)', () => {
  let harness: Harness;
  let pool: Pool;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
  });

  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const login = async (address: string) =>
    cookieOf(await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) }));
  const list = (cookie: string | undefined, query = '') => fetch(`${harness.baseUrl}/api/admin/accounts${query}`, { headers: cookie ? { cookie } : {} });

  // Dựng đúng bối cảnh của SPEC-2/AC-01: 2 alias, 1 admin không hub, 1 alias đã lên admin trên hub-1, 1 tài khoản clean-up pending.
  async function seedAc01() {
    const hub1 = await seedHub(pool, { address: testAddress('hub-1') });
    const hub2 = await seedHub(pool, { address: testAddress('hub-2') });
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const aliasOne = (await seedAccount(pool, { hubId: hub1 })).account;
    const aliasTwo = (await seedAccount(pool, { hubId: hub2 })).account;
    const promoted = (await seedAccount(pool, { role: 'admin', hubId: hub1 })).account;
    const cleanup = (await seedAccount(pool, { state: 'cleanup_pending', hubId: hub2 })).account;
    return { hub1, admin, aliasOne, aliasTwo, promoted, cleanup, cookie: await login(admin.address) };
  }

  it('SPEC-2/AC-01 2 alias, 1 admin không hub, 1 alias lên admin trên hub-1, 1 clean-up pending: 5 dòng, total 5, dấu admin và hub đúng từng dòng', async () => {
    const seeded = await seedAc01();
    const response = await list(seeded.cookie);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { items: ListItem[]; total: number };
    expect(body.items).toHaveLength(5);
    expect(body.total).toBe(5);
    const byId = new Map(body.items.map((item) => [item.id, item]));
    const hub1Address = testAddress('hub-1');
    expect(byId.get(seeded.admin.id)).toMatchObject({ role: 'admin', hub: null, state: 'enabled' });
    expect(byId.get(seeded.promoted.id)).toMatchObject({ role: 'admin', hub: { id: seeded.hub1, address: hub1Address }, state: 'enabled' });
    expect(byId.get(seeded.cleanup.id)).toMatchObject({ role: 'alias', state: 'cleanup_pending' });
    expect(byId.get(seeded.aliasOne.id)).toMatchObject({ role: 'alias', hub: { id: seeded.hub1, address: hub1Address }, state: 'enabled' });
    expect(byId.get(seeded.aliasTwo.id)).toMatchObject({ role: 'alias', state: 'enabled' });
    expect(byId.get(seeded.aliasOne.id)).toMatchObject({ address: seeded.aliasOne.address, display_name: seeded.aliasOne.displayName });
  });

  it('SPEC-2/AC-01 phản hồi không có trường mật khẩu, mã băm hay bí mật: mỗi dòng chỉ gồm id, address, display_name, hub, role, state', async () => {
    const seeded = await seedAc01();
    const text = await (await list(seeded.cookie)).text();
    const body = JSON.parse(text) as { items: Record<string, unknown>[]; total: number };
    expect(Object.keys(body).sort()).toEqual(['items', 'total']);
    for (const item of body.items) expect(Object.keys(item).sort()).toEqual(['address', 'display_name', 'hub', 'id', 'role', 'state']);
    const hash = (await pool.query<{ password_hash: string }>('SELECT password_hash FROM account LIMIT 1')).rows[0]!.password_hash;
    expect(text).not.toContain(hash);
    expect(text.toLowerCase()).not.toMatch(/password|hash|secret/);
  });

  it('SPEC-2/AC-01 filter thu hẹp cả dòng lẫn total, page hợp lệ giữ total, page=0 hay query lạ nhận 400', async () => {
    const seeded = await seedAc01();
    const filtered = (await (await list(seeded.cookie, `?filter=${encodeURIComponent(seeded.cleanup.address)}`)).json()) as { items: ListItem[]; total: number };
    expect(filtered.items.map((item) => item.id)).toEqual([seeded.cleanup.id]);
    expect(filtered.total).toBe(1);
    const first = (await (await list(seeded.cookie, '?page=1')).json()) as { items: ListItem[]; total: number };
    expect(first.total).toBe(5);
    expect((await list(seeded.cookie, '?page=0')).status).toBe(400);
    expect((await list(seeded.cookie, '?role=admin')).status).toBe(400);
  });

  it('SPEC-2/AC-01 phiên alias nhận 403 và không có phiên nhận 401: không dòng nào bị lộ', async () => {
    const seeded = await seedAc01();
    const aliasCookie = await login(seeded.aliasOne.address);
    const forbidden = await list(aliasCookie);
    expect(forbidden.status).toBe(403);
    expect(await forbidden.text()).not.toContain(seeded.admin.address);
    expect((await list(undefined)).status).toBe(401);
  });
});
