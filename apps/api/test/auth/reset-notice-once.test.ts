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
const NEWER_PASSWORD = 'Cc3#ccccc';

// PLAN-2/TK-29: mỗi lần đặt lại báo 1 lần (SPEC-1/R-15 1.0.0, SRC-59; DSN-1/DM-13, DSN-1/RZ-15).
describe('thông báo đặt lại báo 1 lần mỗi lần đặt lại (SPEC-1/R-15, DSN-1/RZ-15)', () => {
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
  type Notice = { at: string };
  const noticesOf = async (response: Response) => ((await response.json()) as { resetNotices: Notice[] }).resetNotices.map((notice) => notice.at);
  const sessionNotices = async (cookie: string) =>
    noticesOf(await fetch(`${harness.baseUrl}/api/auth/session`, { headers: { cookie } }));
  const changePassword = async (cookie: string, currentPassword: string, newPassword: string) =>
    expect((await post('/api/auth/password', { currentPassword, newPassword }, cookie)).status).toBe(204);

  it('SPEC-1/AC-113 đặt lại 09:00; mật khẩu tạm 09:05 và mật khẩu mới 10:00 thấy thông báo, 11:00 không; lịch sử bảo mật vẫn còn', async () => {
    at('2026-11-06T01:50:00Z');
    const adminSide = await admin();
    const target = await alias();
    at('2026-11-06T02:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);

    at('2026-11-06T02:05:00Z');
    const temp = await login(target.address, TEMP_A);
    expect(await noticesOf(temp)).toEqual(['2026-11-06T02:00:00.000Z']);
    await changePassword(cookieOf(temp), TEMP_A, NEW_PASSWORD);

    at('2026-11-06T03:00:00Z');
    const own = await login(target.address, NEW_PASSWORD);
    expect(await noticesOf(own)).toEqual(['2026-11-06T02:00:00.000Z']);
    // Trong phiên đã báo, nạp lại (API-03) vẫn còn thông báo tới khi phiên kết thúc.
    at('2026-11-06T03:30:00Z');
    expect(await sessionNotices(cookieOf(own))).toEqual(['2026-11-06T02:00:00.000Z']);

    at('2026-11-06T04:00:00Z');
    const later = await login(target.address, NEW_PASSWORD);
    expect(await noticesOf(later)).toEqual([]);
    expect(await sessionNotices(cookieOf(later))).toEqual([]);
    expect((await pool.query("SELECT 1 FROM security_history WHERE account_id = $1 AND kind = 'password_reset'", [target.id])).rowCount).toBe(1);
  });

  it('SPEC-1/AC-114 admin đăng nhập bằng mật khẩu tạm 09:01 và 09:30, alias 10:00 bằng mật khẩu tạm rồi 10:30 bằng mật khẩu mới: cả bốn lần đều thấy thông báo', async () => {
    at('2026-11-06T01:50:00Z');
    const adminSide = await admin();
    const target = await alias();
    at('2026-11-06T02:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    for (const time of ['2026-11-06T02:01:00Z', '2026-11-06T02:30:00Z']) {
      at(time);
      expect(await noticesOf(await login(target.address, TEMP_A))).toEqual(['2026-11-06T02:00:00.000Z']);
    }
    at('2026-11-06T03:00:00Z');
    const temp = await login(target.address, TEMP_A);
    expect(await noticesOf(temp)).toEqual(['2026-11-06T02:00:00.000Z']);
    await changePassword(cookieOf(temp), TEMP_A, NEW_PASSWORD);
    at('2026-11-06T03:30:00Z');
    expect(await noticesOf(await login(target.address, NEW_PASSWORD))).toEqual(['2026-11-06T02:00:00.000Z']);
  });

  it('SPEC-1/AC-115 lần 09:00 đã báo lúc 10:00; đặt lại lần nữa 12:00: đăng nhập 13:00 chỉ nêu lần 12:00, 14:00 không hiện; lịch sử có cả hai lần', async () => {
    at('2026-11-06T01:50:00Z');
    const adminSide = await admin();
    const target = await alias();
    at('2026-11-06T02:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_A);
    const first = await login(target.address, TEMP_A);
    await changePassword(cookieOf(first), TEMP_A, NEW_PASSWORD);
    at('2026-11-06T03:00:00Z');
    expect(await noticesOf(await login(target.address, NEW_PASSWORD))).toEqual(['2026-11-06T02:00:00.000Z']);

    at('2026-11-06T05:00:00Z');
    await reset(adminSide.cookie, target.id, TEMP_B);
    const second = await login(target.address, TEMP_B);
    await changePassword(cookieOf(second), TEMP_B, NEWER_PASSWORD);
    at('2026-11-06T06:00:00Z');
    expect(await noticesOf(await login(target.address, NEWER_PASSWORD))).toEqual(['2026-11-06T05:00:00.000Z']);
    at('2026-11-06T07:00:00Z');
    expect(await noticesOf(await login(target.address, NEWER_PASSWORD))).toEqual([]);
    expect((await pool.query("SELECT 1 FROM security_history WHERE account_id = $1 AND kind = 'password_reset'", [target.id])).rowCount).toBe(2);
  });
});
