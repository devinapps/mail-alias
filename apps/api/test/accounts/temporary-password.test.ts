import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const TEMP = 'Temp1234!';
const WRONG = 'Sai1!sai';
const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

describe('admin đặt mật khẩu tạm (DSN-1/API-08, DSN-1/RZ-14, SPEC-1/R-14)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let clock: { now(): Date };
  let testStart: Date;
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
    testStart = (await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  });
  afterEach(() => {
    clock.now = original.now!;
  });

  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const login = (address: string, password: string) => post('/api/auth/login', { address, password });
  const loginCookie = async (address: string, password = PASSWORD) => {
    const response = await login(address, password);
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const reset = (cookie: string | undefined, id: string, temporaryPassword: string) => post(`/api/admin/accounts/${id}/temporary-password`, { temporaryPassword }, cookie);
  const whoami = (cookie: string) => fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } });
  const shape = async (response: Response) => (await response.json()) as { code: string; details?: { violations?: string[] } };
  const alias = async (fields = {}) => (await seedAccount(pool, { hubId, ...fields })).account;
  const admin = async () => {
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null });
    return { account, cookie: await loginCookie(account.address) };
  };
  const setNow = (time: string) => {
    const at = T(time);
    clock.now = () => at;
  };

  it('SPEC-1/AC-26 admin đặt mật khẩu tạm cho alias có 2 phiên: mật khẩu cũ không đăng nhập được, cả 2 phiên 401', async () => {
    const { cookie } = await admin();
    const target = await alias();
    const a = await loginCookie(target.address);
    const b = await loginCookie(target.address);
    const response = await reset(cookie, target.id, TEMP);
    expect(response.status).toBe(204);
    expect((await whoami(a)).status).toBe(401);
    expect((await whoami(b)).status).toBe(401);
    expect((await login(target.address, PASSWORD)).status).toBe(401);
    const fresh = await login(target.address, TEMP);
    expect(fresh.status).toBe(200);
    expect(await fresh.json()).toMatchObject({ mustChangePassword: true });
  });

  it('SPEC-1/AC-28 đặt cho chính mình bị từ chối (403), đặt cho tài khoản không tồn tại bị từ chối (404, kể cả id không phải uuid)', async () => {
    const { account, cookie } = await admin();
    expect((await reset(cookie, account.id, TEMP)).status).toBe(403);
    expect((await reset(cookie, randomUUID(), TEMP)).status).toBe(404);
    expect((await reset(cookie, 'nobody', TEMP)).status).toBe(404);
    expect((await whoami(cookie)).status).toBe(200);
    expect((await login(account.address, PASSWORD)).status).toBe(200);
  });

  it('SPEC-1/AC-29 alias gọi chức năng này bị 403; không phiên thì 401; không có gì đổi', async () => {
    const caller = await alias();
    const target = await alias();
    const cookie = await loginCookie(caller.address);
    expect((await reset(cookie, target.id, TEMP)).status).toBe(403);
    expect((await reset(undefined, target.id, TEMP)).status).toBe(401);
    expect((await login(target.address, PASSWORD)).status).toBe(200);
    expect((await pool.query('SELECT 1 FROM password_reset_notice')).rowCount).toBe(0);
  });

  it('SPEC-1/AC-58 mật khẩu tạm "temp1234" bị từ chối, phản hồi nêu thiếu chữ hoa và ký tự đặc biệt; mật khẩu cũ và phiên còn nguyên', async () => {
    const { cookie } = await admin();
    const target = await alias();
    const session = await loginCookie(target.address);
    const response = await reset(cookie, target.id, 'temp1234');
    expect(response.status).toBe(400);
    expect(await shape(response)).toMatchObject({ code: 'PASSWORD_POLICY', details: { violations: ['missing_uppercase', 'missing_special'] } });
    expect((await whoami(session)).status).toBe(200);
    expect((await login(target.address, PASSWORD)).status).toBe(200);
    expect((await pool.query('SELECT 1 FROM password_reset_notice')).rowCount).toBe(0);
  });

  it('SPEC-1/AC-72 tài khoản bị khóa lúc 10:00:00, admin đặt mật khẩu tạm lúc 10:05, đăng nhập bằng mật khẩu tạm lúc 10:06 thành công và dẫn tới đổi mật khẩu', async () => {
    const { cookie } = await admin();
    const target = await alias();
    setNow('10:00:00');
    for (let i = 0; i < 5; i += 1) await login(target.address, WRONG);
    expect((await login(target.address, PASSWORD)).status).toBe(429);
    const failures = (await pool.query('SELECT id FROM login_failure WHERE account_key = $1 ORDER BY id', [target.address])).rows;

    setNow('10:05:00');
    expect((await reset(cookie, target.id, TEMP)).status).toBe(204);
    expect((await pool.query("SELECT 1 FROM login_lock WHERE scope = 'account' AND key = $1", [target.address])).rowCount).toBe(0);
    // Chỉ gỡ khóa: không đụng login_failure, không ghi login_account_reset (SRC-20#L22).
    expect((await pool.query('SELECT id FROM login_failure WHERE account_key = $1 ORDER BY id', [target.address])).rows).toEqual(failures);
    expect((await pool.query('SELECT 1 FROM login_account_reset WHERE account_key = $1', [target.address])).rowCount).toBe(0);

    setNow('10:06:00');
    const response = await login(target.address, TEMP);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ mustChangePassword: true });
  });

  it('SPEC-1/AC-80 alias bị tắt và alias setup incomplete đều được đặt mật khẩu tạm; trạng thái giữ nguyên', async () => {
    const { cookie } = await admin();
    for (const state of ['disabled', 'setup_incomplete'] as const) {
      const target = await alias({ state });
      expect((await reset(cookie, target.id, TEMP)).status, state).toBe(204);
      const row = (await pool.query<{ state: string; must_change_password: boolean }>('SELECT state, must_change_password FROM account WHERE id = $1', [target.id])).rows[0]!;
      expect(row).toEqual({ state, must_change_password: true });
    }
  });

  it('SPEC-1/AC-82 hai admin cùng lúc đặt mật khẩu tạm khác nhau: chỉ mật khẩu của lần ghi sau đăng nhập được, cả hai lần đều có thông báo và lịch sử', async () => {
    const first = await admin();
    const second = await admin();
    const target = await alias();
    const responses = await Promise.all([reset(first.cookie, target.id, 'Temp1111!'), reset(second.cookie, target.id, 'Temp2222!')]);
    expect(responses.map((response) => response.status)).toEqual([204, 204]);
    const logins = [(await login(target.address, 'Temp1111!')).status, (await login(target.address, 'Temp2222!')).status].sort();
    expect(logins).toEqual([200, 401]);
    const notices = (await pool.query<{ admin_address: string }>('SELECT admin_address FROM password_reset_notice WHERE account_id = $1', [target.id])).rows.map((row) => row.admin_address).sort();
    expect(notices).toEqual([first.account.address, second.account.address].sort());
    const history = (await pool.query<{ actor: string }>("SELECT actor FROM security_history WHERE account_id = $1 AND kind = 'password_reset'", [target.id])).rows;
    expect(history).toHaveLength(2);
  });

  it('SPEC-1/R-14 ghi thông báo, lịch sử bảo mật (actor là admin) và đúng một bản ghi audit; password_version tăng một lần; R-18 các thuộc tính khác giữ nguyên', async () => {
    const { account: adminAccount, cookie } = await admin();
    const target = await alias({ displayName: 'Ten Cu' });
    const before = (await pool.query('SELECT role, state, display_name, hub_id, password_version FROM account WHERE id = $1', [target.id])).rows[0];
    expect((await reset(cookie, target.id, TEMP)).status).toBe(204);
    const after = (await pool.query('SELECT role, state, display_name, hub_id, password_version FROM account WHERE id = $1', [target.id])).rows[0];
    expect({ ...after, password_version: undefined }).toEqual({ ...before, password_version: undefined });
    expect(Number(after.password_version)).toBe(Number(before.password_version) + 1);
    const notice = (await pool.query('SELECT admin_id, admin_address FROM password_reset_notice WHERE account_id = $1', [target.id])).rows;
    expect(notice).toEqual([{ admin_id: adminAccount.id, admin_address: adminAccount.address }]);
    const history = (await pool.query("SELECT actor, kind, host(source_ip) AS ip FROM security_history WHERE account_id = $1 AND kind = 'password_reset'", [target.id])).rows;
    expect(history).toEqual([{ actor: adminAccount.address, kind: 'password_reset', ip: '127.0.0.1' }]);
    const audits = (await pool.query("SELECT actor, target, result FROM audit_entry WHERE action = 'password_reset' AND at >= $1", [testStart])).rows;
    expect(audits).toEqual([{ actor: adminAccount.address, target: target.address, result: 'success' }]);
    expect(JSON.stringify(audits)).not.toContain(TEMP);
  });

  it('SPEC-1/R-14 admin được đặt mật khẩu tạm cho admin khác (spec chỉ cấm đặt cho chính mình): phiên của admin kia bị kết thúc', async () => {
    const caller = await admin();
    const other = await admin();
    expect((await reset(caller.cookie, other.account.id, TEMP)).status).toBe(204);
    expect((await whoami(other.cookie)).status).toBe(401);
    expect((await whoami(caller.cookie)).status).toBe(200);
  });

  it('DSN-1/API-08 thiếu trường hoặc trường thừa bị 400 và không đổi gì', async () => {
    const { cookie } = await admin();
    const target = await alias();
    expect((await post(`/api/admin/accounts/${target.id}/temporary-password`, {}, cookie)).status).toBe(400);
    expect((await post(`/api/admin/accounts/${target.id}/temporary-password`, { temporaryPassword: TEMP, role: 'admin' }, cookie)).status).toBe(400);
    expect((await login(target.address, PASSWORD)).status).toBe(200);
  });
});
