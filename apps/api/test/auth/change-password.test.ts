import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginThrottleService } from '../../src/auth/login-throttle.service';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { SESSION_COOKIE } from '../../src/auth/session-cookie';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const NEW_PASSWORD = 'Bb2@bbbbb';
const WRONG = 'Sai1!sai';

describe('tự đổi mật khẩu (DSN-1/API-04, DSN-1/RZ-11, SPEC-1/R-11, R-04, R-10)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let hasher: PasswordHasher;
  let testStart: Date;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    hubId = await seedHub(pool);
    hasher = harness.app.get(PasswordHasher, { strict: false });
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    testStart = (await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  });

  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const login = (address: string, password: string) => post('/api/auth/login', { address, password });
  const loginCookie = async (address: string, password = PASSWORD) => {
    const response = await login(address, password);
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const change = (cookie: string | undefined, currentPassword: string, newPassword: string) => post('/api/auth/password', { currentPassword, newPassword }, cookie);
  const whoami = (cookie: string) => fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } });
  const shape = async (response: Response) => (await response.json()) as { code: string; details?: { violations?: string[] } };
  const sessions = async () => Number((await pool.query('SELECT count(*) FROM session')).rows[0].count);
  const account = async () => (await seedAccount(pool, { hubId })).account;
  const audits = async (target: string) =>
    (await pool.query<{ action: string; result: string }>('SELECT action, result FROM audit_entry WHERE target = $1 AND at >= $2 ORDER BY action, result', [target, testStart])).rows.map(
      (row) => `${row.action}:${row.result}`,
    );

  it('SPEC-1/AC-06 mật khẩu mới "abc123" bị từ chối và phản hồi nêu từng luật vi phạm; phiên và mật khẩu cũ giữ nguyên', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    const response = await change(cookie, PASSWORD, 'abc123');
    expect(response.status).toBe(400);
    expect(await shape(response)).toMatchObject({ code: 'PASSWORD_POLICY', details: { violations: ['too_short', 'missing_uppercase', 'missing_special'] } });
    expect((await whoami(cookie)).status).toBe(200);
    expect((await login(address, PASSWORD)).status).toBe(200);
  });

  it('SPEC-1/AC-07 "Abcdefg1!" (9 ký tự) và "Abcdef1!" (8 ký tự) đều được chấp nhận', async () => {
    for (const next of ['Abcdefg1!', 'Abcdef1!']) {
      const { address } = await account();
      const cookie = await loginCookie(address);
      expect((await change(cookie, PASSWORD, next)).status, next).toBe(204);
      expect((await login(address, next)).status, next).toBe(200);
    }
  });

  it('SPEC-1/AC-16 đổi trên A: 204, cookie bị xóa, B nhận 401, A cũng hết phiên, mật khẩu cũ không đăng nhập được, mật khẩu mới thì được', async () => {
    const { address } = await account();
    const a = await loginCookie(address);
    const b = await loginCookie(address);
    const response = await change(a, PASSWORD, NEW_PASSWORD);
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toMatch(new RegExp(`^${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`));
    expect(await sessions()).toBe(0);
    expect((await whoami(b)).status).toBe(401);
    expect((await whoami(a)).status).toBe(401);
    expect((await login(address, PASSWORD)).status).toBe(401);
    expect((await login(address, NEW_PASSWORD)).status).toBe(200);
  });

  it('SPEC-1/AC-18 mật khẩu hiện tại sai: 400 CURRENT_PASSWORD_INCORRECT (không phải 401), phiên vẫn dùng được', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    const response = await change(cookie, WRONG, NEW_PASSWORD);
    expect(response.status).toBe(400);
    expect((await shape(response)).code).toBe('CURRENT_PASSWORD_INCORRECT');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect((await whoami(cookie)).status).toBe(200);
    expect((await login(address, PASSWORD)).status).toBe(200);
  });

  it('SPEC-1/AC-19 mật khẩu mới trùng mật khẩu hiện tại bị từ chối (400), không kết thúc phiên, không tính là thất bại', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    const response = await change(cookie, PASSWORD, PASSWORD);
    expect(response.status).toBe(400);
    expect((await shape(response)).code).toBe('PASSWORD_UNCHANGED');
    expect((await whoami(cookie)).status).toBe(200);
    expect((await pool.query('SELECT 1 FROM login_failure WHERE account_key = $1', [address])).rowCount).toBe(0);
    // Không đổi gì nên không ghi audit (ngoài lần đăng nhập).
    expect(await audits(address)).toEqual(['login:success']);
  });

  it('SPEC-1/AC-24 sai mật khẩu hiện tại 5 lần ở màn hình đổi mật khẩu thì lần đăng nhập đúng kế tiếp bị từ chối do khóa', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    for (let i = 0; i < 5; i += 1) expect((await change(cookie, WRONG, NEW_PASSWORD)).status).toBe(400);
    const response = await login(address, PASSWORD);
    expect(response.status).toBe(429);
    expect((await shape(response)).code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('SPEC-1/AC-73 sai mật khẩu hiện tại 5 lần rồi đổi lần thứ 6 nhận 429, phiên không bị kết thúc, Inbox còn dùng được', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    for (let i = 0; i < 5; i += 1) await change(cookie, WRONG, NEW_PASSWORD);
    const sixth = await change(cookie, PASSWORD, NEW_PASSWORD);
    expect(sixth.status).toBe(429);
    expect((await shape(sixth)).code).toBe('TOO_MANY_ATTEMPTS');
    expect((await whoami(cookie)).status).toBe(200);
    expect(await sessions()).toBe(1);
  });

  it('SPEC-1/R-10 chỉ phiên của chính tài khoản bị kết thúc; mật khẩu lưu băm mới, password_version tăng, must_change_password tắt', async () => {
    const mine = await account();
    const other = await account();
    await pool.query('UPDATE account SET must_change_password = true WHERE id = $1', [mine.id]);
    const cookie = await loginCookie(mine.address);
    const otherCookie = await loginCookie(other.address);
    const before = (await pool.query<{ password_version: string }>('SELECT password_version FROM account WHERE id = $1', [mine.id])).rows[0]!.password_version;
    expect((await change(cookie, PASSWORD, NEW_PASSWORD)).status).toBe(204);
    const row = (await pool.query<{ password_hash: string; password_version: string; must_change_password: boolean }>('SELECT password_hash, password_version, must_change_password FROM account WHERE id = $1', [mine.id])).rows[0]!;
    expect(await hasher.verify(row.password_hash, NEW_PASSWORD)).toBe(true);
    expect(Number(row.password_version)).toBe(Number(before) + 1);
    expect(row.must_change_password).toBe(false);
    expect((await whoami(otherCookie)).status).toBe(200);
  });

  it('SPEC-1/R-19 đúng một bản ghi audit cho mỗi lần đổi (thành công, mật khẩu hiện tại sai, bị khóa), không chứa mật khẩu; chính sách vi phạm thì không đếm thất bại', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    await change(cookie, PASSWORD, 'abc123');
    expect(await audits(address)).toEqual(['login:success']);
    await change(cookie, WRONG, NEW_PASSWORD);
    for (let i = 0; i < 4; i += 1) await change(cookie, WRONG, NEW_PASSWORD);
    await change(cookie, PASSWORD, NEW_PASSWORD);
    const trail = await audits(address);
    expect(trail.filter((entry) => entry === 'password_change:failure')).toHaveLength(5);
    expect(trail.filter((entry) => entry === 'login_locked:locked')).toHaveLength(1);
    expect(trail.filter((entry) => entry === 'password_change:locked_out')).toHaveLength(1);
    const all = JSON.stringify((await pool.query('SELECT actor, target, action, result FROM audit_entry WHERE at >= $1', [testStart])).rows);
    expect(all).not.toContain(NEW_PASSWORD);
    expect(all).not.toContain(WRONG);
  });

  it('SPEC-1/R-19 đổi thành công ghi đúng một bản ghi password_change:success cùng giao dịch', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    expect((await change(cookie, PASSWORD, NEW_PASSWORD)).status).toBe(204);
    expect((await audits(address)).filter((entry) => entry.startsWith('password_change'))).toEqual(['password_change:success']);
  });

  it('SPEC-1/R-21 hai lần đổi song song cùng mật khẩu hiện tại: đúng một lần thành công, lần kia bị từ chối (mật khẩu hiện tại không còn đúng)', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    const responses = await Promise.all([change(cookie, PASSWORD, 'Cc3#ccccc'), change(cookie, PASSWORD, 'Dd4$ddddd')]);
    // Lần thua cuộc có hai kết cục hợp lệ tùy ai đến trước: lần thắng đã commit và kết thúc phiên trước khi SessionGuard của lần thua chạy (401), hoặc
    // lần thua qua được guard rồi thấy mật khẩu hiện tại không còn đúng (400, mã riêng, được đếm như một lần thất bại: chủ ý, Notes TK-11).
    const loser = responses.find((response) => response.status !== 204)!;
    expect([400, 401]).toContain(loser.status);
    if (loser.status === 400) expect((await shape(loser)).code).toBe('CURRENT_PASSWORD_INCORRECT');
    expect(responses.filter((response) => response.status === 204)).toHaveLength(1);
    expect(await sessions()).toBe(0);
    expect((await pool.query('SELECT 1 FROM login_failure WHERE account_key = $1', [address])).rowCount).toBe(loser.status === 400 ? 1 : 0);
  });

  it('SPEC-1/R-21 đăng nhập bằng mật khẩu cũ đã verify xong thì mật khẩu bị đổi (qua API) trước khi mở phiên: không có phiên nào sống', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    const original = hasher.verify.bind(hasher);
    let armed = true;
    hasher.verify = async (hash, password) => {
      const ok = await original(hash, password);
      if (ok && armed && password === PASSWORD) {
        armed = false;
        expect((await change(cookie, PASSWORD, NEW_PASSWORD)).status).toBe(204);
      }
      return ok;
    };
    try {
      expect((await login(address, PASSWORD)).status).toBe(401);
    } finally {
      hasher.verify = original;
    }
    expect(await sessions()).toBe(0);
    expect((await login(address, NEW_PASSWORD)).status).toBe(200);
  });

  it('SPEC-1/R-12 khóa hết hạn giữa lần kiểm nhanh và giao dịch: vẫn đổi được (băm tại chỗ), không phải 500', async () => {
    const { address } = await account();
    const cookie = await loginCookie(address);
    const spy = vi.spyOn(harness.app.get(LoginThrottleService, { strict: false }), 'isLocked').mockResolvedValueOnce(true);
    const response = await change(cookie, PASSWORD, NEW_PASSWORD);
    spy.mockRestore();
    expect(response.status).toBe(204);
    expect((await login(address, NEW_PASSWORD)).status).toBe(200);
  });

  it('DSN-1/API-04 không có phiên thì 401; thiếu trường thì 400 theo ValidationPipe; không nhận trường thừa', async () => {
    expect((await change(undefined, PASSWORD, NEW_PASSWORD)).status).toBe(401);
    const { address } = await account();
    const cookie = await loginCookie(address);
    expect((await post('/api/auth/password', { currentPassword: PASSWORD }, cookie)).status).toBe(400);
    expect((await post('/api/auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, role: 'admin' }, cookie)).status).toBe(400);
    expect((await whoami(cookie)).status).toBe(200);
  });
});
