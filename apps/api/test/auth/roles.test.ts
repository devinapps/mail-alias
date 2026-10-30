import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { MailboxProbesModule } from '../support/mailbox-probes';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';

describe('khóa vai trò ở máy chủ (SPEC-1/R-16, DSN-1/RZ-16, API-15, API-16)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;

  beforeAll(async () => {
    harness = await startHarness([MailboxProbesModule]);
    pool = harness.pool;
    hubId = await seedHub(pool);
  }, 240_000);
  afterAll(async () => harness?.close());

  const login = async (role: 'alias' | 'admin', fields = {}) => {
    const { account } = await seedAccount(pool, { role, hubId: role === 'alias' ? hubId : null, ...fields });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return { account, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };
  const get = (path: string, cookie: string) => fetch(`${harness.baseUrl}${path}`, { headers: { cookie } });
  const body = async (response: Response) => (await response.json()) as { code: string; details?: { reason?: string } };
  const MAILBOX_PATHS = ['/api/mail/inbox', '/api/mail/messages/abc', '/api/calendar/events', '/api/files', '/api/docs', '/api/sso/launch'];

  it('SPEC-1/AC-31 admin gọi Inbox, mở thư, lịch, Drive, tài liệu và SSO: mỗi lần 403 với lý do "login admin không có hộp thư", không nội dung nào được trả', async () => {
    const { cookie } = await login('admin');
    for (const path of MAILBOX_PATHS) {
      const response = await get(path, cookie);
      expect(response.status, path).toBe(403);
      const text = JSON.stringify(await body(response));
      expect(text, path).toContain('admin_has_no_mailbox');
      expect(text, path).not.toMatch(/noi-dung|lich|drive|tai-lieu|sso"/);
    }
  });

  it('SPEC-1/AC-32 alias gọi route khu admin bỏ qua giao diện: 403 (không có lý do hộp thư); route hộp thư vẫn vào được; admin vào được route admin (route liệt kê tài khoản do PLAN của SPEC-2 thêm, bảng tiền tố sẽ bắt nó)', async () => {
    const { cookie } = await login('alias');
    const forbidden = await get('/api/admin/accounts/00000000-0000-4000-8000-000000000000/security-history', cookie);
    expect(forbidden.status).toBe(403);
    const result = await body(forbidden);
    expect(result.code).toBe('FORBIDDEN');
    expect(result.details?.reason).toBeUndefined();
    for (const path of MAILBOX_PATHS) expect((await get(path, cookie)).status, path).toBe(200);
    // Đối chứng phía admin: cùng khu vực, admin vào được (đặt mật khẩu tạm cho một alias).
    const adminSide = await login('admin');
    const target = await login('alias');
    const reset = await fetch(`${harness.baseUrl}/api/admin/accounts/${target.account.id}/temporary-password`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminSide.cookie },
      body: JSON.stringify({ temporaryPassword: 'Temp1234!' }),
    });
    expect(reset.status).toBe(204);
  });

  it('SPEC-1/AC-83 alias phải đổi mật khẩu bị 403 cùng mã FORBIDDEN ở route hộp thư; alias đã đổi mật khẩu gọi khu admin cũng 403 cùng mã', async () => {
    const temp = await login('alias', { mustChangePassword: true });
    const inbox = await get('/api/mail/inbox', temp.cookie);
    expect(inbox.status).toBe(403);
    expect((await body(inbox)).code).toBe('FORBIDDEN');
    const normal = await login('alias');
    const adminRoute = await get('/api/admin/accounts/00000000-0000-4000-8000-000000000000/security-history', normal.cookie);
    expect(adminRoute.status).toBe(403);
    expect((await body(adminRoute)).code).toBe('FORBIDDEN');
  });

  it('SPEC-1/R-16 vai trò đọc từ account.role ở mỗi request, không từ token: đổi vai trò thì cùng cookie nhận kết quả mới ngay', async () => {
    const { account, cookie } = await login('alias');
    expect((await get('/api/mail/inbox', cookie)).status).toBe(200);
    await pool.query("UPDATE account SET role = 'admin' WHERE id = $1", [account.id]);
    expect((await get('/api/mail/inbox', cookie)).status).toBe(403);
    await pool.query("UPDATE account SET role = 'alias' WHERE id = $1", [account.id]);
    expect((await get('/api/mail/inbox', cookie)).status).toBe(200);
  });

  it('DSN-1/API-15 không phiên thì 401 ở cả hai nhóm route (không lộ vai trò nào được phép)', async () => {
    for (const path of [...MAILBOX_PATHS, '/api/admin/accounts/00000000-0000-4000-8000-000000000000/security-history']) {
      expect((await fetch(`${harness.baseUrl}${path}`)).status, path).toBe(401);
    }
  });
});
