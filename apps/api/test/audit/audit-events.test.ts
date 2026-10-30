import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const WRONG = 'Sai1!sai';
const NEW_PASSWORD = 'Bb2@bbbbb';
const TEMP = 'Temp1234!';

type Row = { actor: string; target: string; at: Date; source_ip: string | null; action: string; result: string };

// SPEC-1/R-19: mỗi việc tạo đúng một bản ghi audit đủ actor, target, thời điểm, địa chỉ nguồn, kết quả (lần thất bại tạo khóa có hai). Test cắt ngang các luồng:
// sự kiện nào thiếu hoặc ghi đôi thì sửa ở TK-19.
describe('mỗi sự kiện đúng một bản ghi audit (SPEC-1/AC-39, SPEC-1/R-19)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    hubId = await seedHub(pool);
  }, 240_000);
  afterAll(async () => harness?.close());

  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const rows = async () => (await pool.query<Row>('SELECT actor, target, at, host(source_ip) AS source_ip, action, result FROM audit_entry ORDER BY at, id')).rows;
  // Chạy một hành động và trả các bản ghi audit mới sinh ra (bản ghi của chính hành động đó, vì mỗi test file có DB riêng và hành động chạy tuần tự).
  async function produced(action: () => Promise<unknown>): Promise<Row[]> {
    const before = (await rows()).length;
    await action();
    return (await rows()).slice(before);
  }
  const label = (list: Row[]) => list.map((row) => `${row.action}:${row.result}`).sort();
  const complete = (list: Row[]) => {
    for (const row of list) {
      expect(row.actor).toBeTruthy();
      expect(row.target).toBeTruthy();
      expect(row.at).toBeInstanceOf(Date);
      expect(row.source_ip).toBe('127.0.0.1');
      expect(row.action).toBeTruthy();
      expect(row.result).toBeTruthy();
    }
  };

  it('SPEC-1/AC-39 đăng nhập đúng, đăng nhập sai, bị khóa, đăng xuất, đổi mật khẩu, admin đặt lại, đổi vai trò: mỗi việc đúng một bản ghi (lần thứ 5 gây khóa có hai)', async () => {
    const { account: adminAccount } = await seedAccount(pool, { role: 'admin', hubId: null });
    const adminCookie = cookieOf(await post('/api/auth/login', { address: adminAccount.address, password: PASSWORD }));
    const { account: user } = await seedAccount(pool, { hubId });
    const { account: member } = await seedAccount(pool, { hubId });

    // Đăng nhập đúng.
    let cookie = '';
    const loginOk = await produced(async () => {
      cookie = cookieOf(await post('/api/auth/login', { address: user.address, password: PASSWORD }));
    });
    expect(label(loginOk)).toEqual(['login:success']);
    complete(loginOk);

    // Đăng nhập sai.
    const wrong = await produced(() => post('/api/auth/login', { address: user.address, password: WRONG }));
    expect(label(wrong)).toEqual(['login:failure']);
    complete(wrong);

    // Bị khóa: các lần sai 2 tới 4 mỗi lần một bản ghi, lần thứ 5 hai bản ghi (thất bại và khóa), lần thứ 6 một bản ghi (bị 429).
    for (let i = 0; i < 3; i += 1) expect(label(await produced(() => post('/api/auth/login', { address: user.address, password: WRONG })))).toEqual(['login:failure']);
    const fifth = await produced(() => post('/api/auth/login', { address: user.address, password: WRONG }));
    expect(label(fifth)).toEqual(['login:failure', 'login_locked:locked']);
    complete(fifth);
    const sixth = await produced(() => post('/api/auth/login', { address: user.address, password: PASSWORD }));
    expect(label(sixth)).toEqual(['login:locked_out']);
    complete(sixth);

    // Admin đặt lại mật khẩu (gỡ khóa): một bản ghi.
    const reset = await produced(() => post(`/api/admin/accounts/${user.id}/temporary-password`, { temporaryPassword: TEMP }, adminCookie));
    expect(label(reset)).toEqual(['password_reset:success']);
    complete(reset);
    expect(reset[0]).toMatchObject({ actor: adminAccount.address, target: user.address });

    // Đăng nhập bằng mật khẩu tạm rồi đổi mật khẩu: bản ghi đăng nhập, rồi đúng một bản ghi đổi mật khẩu.
    await produced(async () => {
      cookie = cookieOf(await post('/api/auth/login', { address: user.address, password: TEMP }));
    });
    const change = await produced(() => post('/api/auth/password', { currentPassword: TEMP, newPassword: NEW_PASSWORD }, cookie));
    expect(label(change)).toEqual(['password_change:success']);
    complete(change);

    // Đăng xuất: đúng một bản ghi khi có phiên; không có bản ghi khi không có phiên.
    cookie = cookieOf(await post('/api/auth/login', { address: user.address, password: NEW_PASSWORD }));
    const logout = await produced(() => post('/api/auth/logout', {}, cookie));
    expect(label(logout)).toEqual(['logout:success']);
    complete(logout);
    expect(await produced(() => post('/api/auth/logout', {}))).toEqual([]);

    // Đổi vai trò: cấp rồi thu hồi, mỗi việc một bản ghi.
    const granted = await produced(() => post(`/api/admin/accounts/${member.id}/admin-role`, { confirmed: true }, adminCookie));
    expect(label(granted)).toEqual(['role_change:granted']);
    complete(granted);
    const revoked = await produced(() => fetch(`${harness.baseUrl}/api/admin/accounts/${member.id}/admin-role`, { method: 'DELETE', headers: { cookie: adminCookie } }));
    // member vừa là alias có hub nên thu hồi được; đúng một bản ghi.
    expect(label(revoked)).toEqual(['role_change:revoked']);
    complete(revoked);
  });

  it('SPEC-1/R-19 mật khẩu hiện tại sai khi đổi mật khẩu và thao tác không đổi gì (cấp cho người đã là admin) không ghi sai số bản ghi', async () => {
    const { account: adminAccount } = await seedAccount(pool, { role: 'admin', hubId: null });
    const adminCookie = cookieOf(await post('/api/auth/login', { address: adminAccount.address, password: PASSWORD }));
    const { account: other } = await seedAccount(pool, { role: 'admin', hubId: null });
    expect(await produced(() => post(`/api/admin/accounts/${other.id}/admin-role`, {}, adminCookie))).toEqual([]);
    const { account } = await seedAccount(pool, { hubId });
    const cookie = cookieOf(await post('/api/auth/login', { address: account.address, password: PASSWORD }));
    expect(label(await produced(() => post('/api/auth/password', { currentPassword: WRONG, newPassword: NEW_PASSWORD }, cookie)))).toEqual(['password_change:failure']);
  });
});
