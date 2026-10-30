import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const TEMP_A = 'Temp1111!';
const TEMP_B = 'Temp2222!';
const NEW_PASSWORD = 'Bb2@bbbbb';

type Entry = { kind: string; actor: string; at: string; sourceIp: string };

describe('lịch sử bảo mật (SPEC-1/R-15, R-17, DSN-1/API-05, API-06, API-07, DM-14)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let clock: { now(): Date };
  const original = { now: undefined as undefined | (() => Date) };

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    hubId = await seedHub(pool);
    clock = harness.app.get(SESSION_CLOCK, { strict: false });
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    original.now = clock.now;
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
  });
  afterEach(() => {
    clock.now = original.now!;
  });

  const at = (iso: string) => {
    const when = new Date(iso);
    clock.now = () => when;
  };
  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const login = (address: string, password: string) => post('/api/auth/login', { address, password });
  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const admin = async () => {
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null });
    return { account, cookie: cookieOf(await login(account.address, PASSWORD)) };
  };
  const alias = async () => (await seedAccount(pool, { hubId })).account;
  const reset = (cookie: string, id: string, temporaryPassword: string) => post(`/api/admin/accounts/${id}/temporary-password`, { temporaryPassword }, cookie);
  const history = (cookie: string, query = '') => fetch(`${harness.baseUrl}/api/me/security-history${query}`, { headers: { cookie } });
  const entries = async (cookie: string, query = '') => (await (await history(cookie, query)).json()) as Entry[];
  const rows = async () => Number((await pool.query('SELECT count(*) FROM security_history')).rows[0].count);

  it('SPEC-1/AC-53 lịch sử hiện lần đặt lại lúc 09:30 và lần đăng nhập lúc 09:31 kèm địa chỉ nguồn', async () => {
    at('2026-03-10T09:20:00Z');
    const adminSide = await admin();
    const target = await alias();
    at('2026-03-10T09:30:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    at('2026-03-10T09:31:00Z');
    const session = cookieOf(await login(target.address, TEMP_A));
    expect((await post('/api/auth/password', { currentPassword: TEMP_A, newPassword: NEW_PASSWORD }, session)).status).toBe(204);
    at('2026-03-10T09:40:00Z');
    const fresh = cookieOf(await login(target.address, NEW_PASSWORD));
    const list = await entries(fresh);
    expect(list.map((entry) => [entry.kind, entry.actor, entry.at, entry.sourceIp])).toEqual([
      ['login', target.address, '2026-03-10T09:40:00.000Z', '127.0.0.1'],
      ['login', target.address, '2026-03-10T09:31:00.000Z', '127.0.0.1'],
      ['password_reset', adminSide.account.address, '2026-03-10T09:30:00.000Z', '127.0.0.1'],
    ]);
  });

  it('SPEC-1/AC-60 alias vừa đăng nhập bằng mật khẩu tạm xem được lịch sử và đăng xuất được dù chưa đổi mật khẩu', async () => {
    const adminSide = await admin();
    const target = await alias();
    await reset(adminSide.cookie, target.id, TEMP_A);
    const session = cookieOf(await login(target.address, TEMP_A));
    expect((await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie: session } })).status).toBe(403);
    expect((await history(session)).status).toBe(200);
    expect((await post('/api/auth/logout', {}, session)).status).toBe(204);
  });

  it('SPEC-1/AC-82 lịch sử liệt kê cả lần đặt lại của A và của B', async () => {
    const a = await admin();
    const b = await admin();
    const target = await alias();
    await Promise.all([reset(a.cookie, target.id, TEMP_A), reset(b.cookie, target.id, TEMP_B)]);
    const winner = (await login(target.address, TEMP_A)).status === 200 ? TEMP_A : TEMP_B;
    const session = cookieOf(await login(target.address, winner));
    const resets = (await entries(session)).filter((entry) => entry.kind === 'password_reset').map((entry) => entry.actor).sort();
    expect(resets).toEqual([a.account.address, b.account.address].sort());
  });

  it('SPEC-1/AC-88 admin gọi xem lịch sử của người khác bị 403 (và alias cũng 403, không phiên 401); không có kết quả thành công nào', async () => {
    const adminSide = await admin();
    const target = await alias();
    const caller = await alias();
    const callerCookie = cookieOf(await login(caller.address, PASSWORD));
    for (const id of [target.id, adminSide.account.id]) {
      const response = await fetch(`${harness.baseUrl}/api/admin/accounts/${id}/security-history`, { headers: { cookie: adminSide.cookie } });
      expect(response.status, id).toBe(403);
      expect(JSON.stringify(await response.json())).not.toContain(target.address);
    }
    expect((await fetch(`${harness.baseUrl}/api/admin/accounts/${target.id}/security-history`, { headers: { cookie: callerCookie } })).status).toBe(403);
    expect((await fetch(`${harness.baseUrl}/api/admin/accounts/${target.id}/security-history`)).status).toBe(401);
  });

  it('SPEC-1/AC-54 sửa và xóa một mục lịch sử (PUT, PATCH, DELETE, POST) của alias và của admin đều 404; mục vẫn còn', async () => {
    const adminSide = await admin();
    const target = await alias();
    const session = cookieOf(await login(target.address, PASSWORD));
    const before = await rows();
    const entry = (await pool.query<{ id: string }>('SELECT id FROM security_history WHERE account_id = $1', [target.id])).rows[0]!.id;
    for (const cookie of [session, adminSide.cookie]) {
      for (const method of ['PUT', 'PATCH', 'DELETE', 'POST']) {
        for (const path of ['/api/me/security-history', `/api/me/security-history/${entry}`]) {
          const response = await fetch(`${harness.baseUrl}${path}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: method === 'DELETE' ? undefined : '{}' });
          expect(response.status, `${method} ${path}`).toBe(404);
        }
      }
    }
    expect(await rows()).toBe(before);
    await expect(pool.query('UPDATE security_history SET actor = $1 WHERE id = $2', ['x', entry])).rejects.toThrow();
    await expect(pool.query('DELETE FROM security_history WHERE id = $1', [entry])).rejects.toThrow();
  });

  it('SPEC-1/AC-95 hai lần đặt lại (A lúc 09:00, B lúc 10:00) và lần đăng nhập lúc 09:01 đều có trong lịch sử; thông báo liệt kê cả hai lần', async () => {
    at('2026-11-02T08:50:00Z');
    const a = await admin();
    const b = await admin();
    const target = await alias();
    at('2026-11-02T09:00:00Z');
    await reset(a.cookie, target.id, TEMP_A);
    at('2026-11-02T09:01:00Z');
    expect((await login(target.address, TEMP_A)).status).toBe(200);
    at('2026-11-02T10:00:00Z');
    await reset(b.cookie, target.id, TEMP_B);
    at('2026-11-02T10:30:00Z');
    const response = await login(target.address, TEMP_B);
    expect(((await response.clone().json()) as { resetNotices: { at: string }[] }).resetNotices.map((notice) => notice.at)).toEqual(['2026-11-02T09:00:00.000Z', '2026-11-02T10:00:00.000Z']);
    const list = await entries(cookieOf(response));
    expect(list.map((entry) => [entry.kind, entry.at])).toEqual([
      ['login', '2026-11-02T10:30:00.000Z'],
      ['password_reset', '2026-11-02T10:00:00.000Z'],
      ['login', '2026-11-02T09:01:00.000Z'],
      ['password_reset', '2026-11-02T09:00:00.000Z'],
    ]);
  });

  it('DSN-1/API-05 chỉ lịch sử của chính mình, mới nhất trước, phân trang bằng limit và offset; tham số sai bị 400; không phiên 401', async () => {
    const mine = await alias();
    const other = await alias();
    for (let i = 0; i < 5; i += 1) {
      at(`2026-03-10T09:0${i}:00Z`);
      await login(mine.address, PASSWORD);
    }
    const session = cookieOf(await login(mine.address, PASSWORD));
    await login(other.address, PASSWORD);
    const all = await entries(session);
    expect(all).toHaveLength(6);
    expect(all.every((entry) => entry.actor === mine.address)).toBe(true);
    expect(all.map((entry) => entry.at)).toEqual([...all.map((entry) => entry.at)].sort().reverse());
    expect((await entries(session, '?limit=2')).map((entry) => entry.at)).toEqual(all.slice(0, 2).map((entry) => entry.at));
    expect((await entries(session, '?limit=2&offset=2')).map((entry) => entry.at)).toEqual(all.slice(2, 4).map((entry) => entry.at));
    expect(await entries(session, '?offset=100')).toEqual([]);
    for (const bad of ['?limit=0', '?limit=-1', '?limit=abc', '?limit=1000', '?offset=-1', '?offset=x']) expect((await history(session, bad)).status, bad).toBe(400);
    expect((await fetch(`${harness.baseUrl}/api/me/security-history`)).status).toBe(401);
  });
});
