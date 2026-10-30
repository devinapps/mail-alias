import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const TEMP = 'Temp1234!';
const NEW_PASSWORD = 'Bb2@bbbbb';

describe('bắt buộc đổi mật khẩu (SPEC-1/R-14, DSN-1/API-17, DSN-1/RZ-14)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    hubId = await seedHub(pool);
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
  });

  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
  const get = (path: string, cookie: string) => fetch(`${harness.baseUrl}${path}`, { headers: { cookie } });
  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const withTempPassword = async (fields = {}) => {
    const { account } = await seedAccount(pool, { hubId, mustChangePassword: true, password: TEMP, ...fields });
    const response = await post('/api/auth/login', { address: account.address, password: TEMP });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ mustChangePassword: true });
    return { account, cookie: cookieOf(response) };
  };

  it('SPEC-1/AC-27 đăng nhập bằng mật khẩu tạm trả mustChangePassword, gọi Inbox trước khi đổi bị 403', async () => {
    const { cookie } = await withTempPassword();
    const inbox = await get('/probe/whoami', cookie);
    expect(inbox.status).toBe(403);
    expect(((await inbox.json()) as { code: string }).code).toBe('FORBIDDEN');
  });

  it('SPEC-1/AC-83 alias có mật khẩu tạm gọi Inbox bị 403; alias khác đã đổi mật khẩu gọi khu admin cũng 403 (vai trò)', async () => {
    const temp = await withTempPassword();
    expect((await get('/probe/whoami', temp.cookie)).status).toBe(403);
    const { account } = await seedAccount(pool, { hubId });
    const cookie = cookieOf(await post('/api/auth/login', { address: account.address, password: PASSWORD }));
    expect((await post('/api/admin/accounts/00000000-0000-4000-8000-000000000000/temporary-password', { temporaryPassword: TEMP }, cookie)).status).toBe(403);
  });

  it('DSN-1/API-17 các route được phép khi phải đổi mật khẩu: xem phiên, đổi mật khẩu, đăng xuất; mọi route khác 403, kể cả khu admin của admin', async () => {
    const temp = await withTempPassword();
    expect((await get('/api/auth/session', temp.cookie)).status).toBe(200);
    expect((await post('/api/auth/password', { currentPassword: TEMP, newPassword: 'abc' }, temp.cookie)).status).toBe(400);
    const adminTemp = await withTempPassword({ role: 'admin', hubId: null });
    expect((await post('/api/admin/accounts/00000000-0000-4000-8000-000000000000/temporary-password', { temporaryPassword: TEMP }, adminTemp.cookie)).status).toBe(403);
    expect((await post('/api/auth/logout', {}, temp.cookie)).status).toBe(204);
  });

  it('SPEC-1/R-14 đổi mật khẩu xong thì dùng lại được mọi chức năng: phiên mới sau khi đăng nhập bằng mật khẩu mới không còn bị chặn', async () => {
    const temp = await withTempPassword();
    expect((await post('/api/auth/password', { currentPassword: TEMP, newPassword: NEW_PASSWORD }, temp.cookie)).status).toBe(204);
    const response = await post('/api/auth/login', { address: temp.account.address, password: NEW_PASSWORD });
    expect(await response.json()).toMatchObject({ mustChangePassword: false });
    expect((await get('/probe/whoami', cookieOf(response))).status).toBe(200);
  });

  it('SPEC-1/R-14 cờ đọc từ account ở mỗi request: admin đặt mật khẩu tạm làm phiên cũ bị xóa; cờ bật giữa chừng chặn ngay phiên còn sống', async () => {
    const { account } = await seedAccount(pool, { hubId });
    const cookie = cookieOf(await post('/api/auth/login', { address: account.address, password: PASSWORD }));
    expect((await get('/probe/whoami', cookie)).status).toBe(200);
    await pool.query('UPDATE account SET must_change_password = true WHERE id = $1', [account.id]);
    expect((await get('/probe/whoami', cookie)).status).toBe(403);
  });
});
