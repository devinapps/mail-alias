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

describe('thông báo đặt lại mật khẩu (SPEC-1/R-14, SPEC-1/R-15, DSN-1/API-03, DSN-1/RZ-15)', () => {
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
    const response = await login(account.address, PASSWORD);
    expect(response.status).toBe(200);
    return { account, cookie: cookieOf(response) };
  };
  const alias = async () => (await seedAccount(pool, { hubId })).account;
  const reset = (cookie: string, id: string, temporaryPassword: string) => post(`/api/admin/accounts/${id}/temporary-password`, { temporaryPassword }, cookie);
  type Notice = { adminAddress: string; at: string; text: string };

  it('SPEC-1/AC-30 mật khẩu tạm đặt lúc 23:50 ngày 31/10/2026 giờ Việt Nam (16:50 UTC), đăng nhập ngày 03/11/2026: thấy câu nêu admin và giờ công ty; có audit của việc đặt lại', async () => {
    at('2026-10-31T16:40:00Z');
    const adminSide = await admin();
    const target = await alias();
    at('2026-10-31T16:50:00Z');
    expect((await reset(adminSide.cookie, target.id, TEMP_A)).status).toBe(204);
    at('2026-11-03T03:00:00Z');
    const response = await login(target.address, TEMP_A);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { resetNotices: Notice[]; mustChangePassword: boolean };
    expect(body.mustChangePassword).toBe(true);
    expect(body.resetNotices).toEqual([
      { adminAddress: adminSide.account.address, at: '2026-10-31T16:50:00.000Z', text: `${adminSide.account.address} đặt lại mật khẩu lúc 23:50 ngày 31/10/2026` },
    ]);
    const audit = await pool.query("SELECT 1 FROM audit_entry WHERE action = 'password_reset' AND target = $1", [target.address]);
    expect(audit.rowCount).toBe(1);
  });

  it('SPEC-1/AC-81 hai admin đặt lại lúc 09:00 và 09:10: đăng nhập bằng mật khẩu của B lúc 09:20 thấy cả hai lần theo thứ tự, mật khẩu của A không đăng nhập được', async () => {
    const a = await admin();
    const b = await admin();
    const target = await alias();
    at('2026-03-10T09:00:00Z');
    await reset(a.cookie, target.id, TEMP_A);
    at('2026-03-10T09:10:00Z');
    await reset(b.cookie, target.id, TEMP_B);
    at('2026-03-10T09:20:00Z');
    expect((await login(target.address, TEMP_A)).status).toBe(401);
    const body = (await (await login(target.address, TEMP_B)).json()) as { resetNotices: Notice[] };
    expect(body.resetNotices.map((notice) => [notice.adminAddress, notice.at])).toEqual([
      [a.account.address, '2026-03-10T09:00:00.000Z'],
      [b.account.address, '2026-03-10T09:10:00.000Z'],
    ]);
  });

  it('SPEC-1/AC-96 biên 30 ngày: đăng nhập 30 ngày trừ 1 phút sau lần đặt lại thấy thông báo, 30 ngày cộng 1 phút thì không; lịch sử bảo mật vẫn còn', async () => {
    at('2026-10-01T08:50:00Z');
    const adminSide = await admin();
    const target = await alias();
    at('2026-10-01T09:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    const first = await login(target.address, TEMP_A);
    expect(((await first.json()) as { resetNotices: Notice[] }).resetNotices).toHaveLength(1);
    expect((await post('/api/auth/password', { currentPassword: TEMP_A, newPassword: NEW_PASSWORD }, cookieOf(first))).status).toBe(204);

    at('2026-10-31T08:59:00Z');
    const inside = await login(target.address, NEW_PASSWORD);
    expect(((await inside.json()) as { resetNotices: Notice[] }).resetNotices.map((notice) => notice.at)).toEqual(['2026-10-01T09:00:00.000Z']);
    at('2026-10-31T09:01:00Z');
    const outside = await login(target.address, NEW_PASSWORD);
    expect(((await outside.json()) as { resetNotices: Notice[] }).resetNotices).toEqual([]);
    expect((await pool.query("SELECT 1 FROM security_history WHERE account_id = $1 AND kind = 'password_reset'", [target.id])).rowCount).toBe(1);
  });

  it('SPEC-1/AC-96 đúng 30 ngày sau lần đặt lại thì thông báo không còn hiện (at > now - 30 ngày)', async () => {
    at('2026-10-01T08:50:00Z');
    const adminSide = await admin();
    const target = await alias();
    at('2026-10-01T09:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    const first = await login(target.address, TEMP_A);
    await post('/api/auth/password', { currentPassword: TEMP_A, newPassword: NEW_PASSWORD }, cookieOf(first));
    at('2026-10-31T09:00:00Z');
    expect(((await (await login(target.address, NEW_PASSWORD)).json()) as { resetNotices: Notice[] }).resetNotices).toEqual([]);
  });

  it('SPEC-1/AC-97 không có endpoint đóng thông báo (404); đăng nhập lại lúc 11:00 vẫn hiện thông báo của lần đặt lại lúc 09:00', async () => {
    const adminSide = await admin();
    const target = await alias();
    at('2026-03-10T09:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    at('2026-03-10T09:05:00Z');
    const session = cookieOf(await login(target.address, TEMP_A));
    // SPEC-1/AC-97 (SPEC-1 1.0.0): lần 11:00 là lần đầu bằng mật khẩu tự đặt; thử đóng bằng phiên mật khẩu tạm trước khi đổi.
    const fresh = session;
    for (const path of ['/api/auth/reset-notices/close', '/api/auth/notices/dismiss', '/api/me/reset-notices']) {
      expect((await post(path, {}, fresh)).status, path).toBe(404);
      expect((await fetch(`${harness.baseUrl}${path}`, { method: 'DELETE', headers: { cookie: fresh } })).status, path).toBe(404);
    }
    expect((await post('/api/auth/password', { currentPassword: TEMP_A, newPassword: NEW_PASSWORD }, session)).status).toBe(204);
    at('2026-03-10T11:00:00Z');
    const body = (await (await login(target.address, NEW_PASSWORD)).json()) as { resetNotices: Notice[] };
    expect(body.resetNotices.map((notice) => notice.at)).toEqual(['2026-03-10T09:00:00.000Z']);
  });

  it('DSN-1/API-03 GET /api/auth/session trả địa chỉ, tên hiển thị, vai trò, cờ đổi mật khẩu và thông báo; không phiên thì 401', async () => {
    const adminSide = await admin();
    const target = await alias();
    at('2026-03-10T09:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    const cookie = cookieOf(await login(target.address, TEMP_A));
    const response = await fetch(`${harness.baseUrl}/api/auth/session`, { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      address: target.address,
      displayName: target.displayName,
      role: 'alias',
      mustChangePassword: true,
      resetNotices: [{ adminAddress: adminSide.account.address, at: '2026-03-10T09:00:00.000Z', text: expect.stringContaining('đặt lại mật khẩu lúc') }],
    });
    expect((await fetch(`${harness.baseUrl}/api/auth/session`)).status).toBe(401);
  });

  it('SPEC-1/R-15 thông báo chỉ của chính tài khoản: tài khoản khác không thấy lần đặt lại của người này', async () => {
    const adminSide = await admin();
    const target = await alias();
    const other = await alias();
    at('2026-03-10T09:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    const body = (await (await login(other.address, PASSWORD)).json()) as { resetNotices: Notice[] };
    expect(body.resetNotices).toEqual([]);
  });
});
