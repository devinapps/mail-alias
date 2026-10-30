import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const WRONG = 'Sai1!sai';
const NEW_PASSWORD = 'Bb2@bbbbb';
const TEMP = 'Temp1234!';

// SPEC-1/R-03: không màn hình, phản hồi, log hay export nào chứa mật khẩu dạng chữ hay mã băm. Test quét mọi thân phản hồi của các endpoint SPEC-1, toàn bộ log của luồng và
// mọi DTO tài khoản. File export tài khoản và màn hình danh sách của khu admin thuộc SPEC-2 phải chạy lại phép quét này khi có.
describe('không lộ mật khẩu hay mã băm (SPEC-1/AC-55, SPEC-1/R-03, DSN-1/RZ-03)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    hubId = await seedHub(pool);
  }, 240_000);
  afterAll(async () => harness?.close());

  it('SPEC-1/AC-55 3 tài khoản và một lần đổi mật khẩu: không thân phản hồi, dòng log hay DTO nào chứa mật khẩu dạng chữ hay mã băm', async () => {
    const logs: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      logs.push(String(chunk));
      return (write as (...args: unknown[]) => boolean)(chunk, ...rest);
    }) as never);
    const bodies: string[] = [];
    const call = async (path: string, init: RequestInit = {}) => {
      const response = await fetch(`${harness.baseUrl}${path}`, init);
      bodies.push(`${response.status} ${await response.clone().text()}`);
      return response;
    };
    const json = (body: unknown, cookie?: string): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;

    try {
      const { account: adminAccount } = await seedAccount(pool, { role: 'admin', hubId: null });
      const { account: a } = await seedAccount(pool, { hubId });
      const { account: b } = await seedAccount(pool, { hubId });
      const admin = cookieOf(await call('/api/auth/login', json({ address: adminAccount.address, password: PASSWORD })));
      const cookieA = cookieOf(await call('/api/auth/login', json({ address: a.address, password: PASSWORD })));
      await call('/api/auth/login', json({ address: a.address, password: WRONG }));
      await call('/api/auth/login', json({ address: 'khong-ton-tai@example.invalid', password: WRONG }));
      await call('/api/auth/session', { headers: { cookie: cookieA } });
      await call('/api/me/security-history', { headers: { cookie: cookieA } });
      await call('/api/auth/password', json({ currentPassword: WRONG, newPassword: NEW_PASSWORD }, cookieA));
      await call('/api/auth/password', json({ currentPassword: PASSWORD, newPassword: 'abc' }, cookieA));
      await call('/api/auth/password', json({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }, cookieA));
      await call(`/api/admin/accounts/${b.id}/temporary-password`, json({ temporaryPassword: TEMP }, admin));
      await call(`/api/admin/accounts/${b.id}/temporary-password`, json({ temporaryPassword: 'temp1234' }, admin));
      await call(`/api/admin/accounts/${b.id}/admin-role`, json({ confirmed: true }, admin));
      await call('/api/auth/login', json({ address: b.address, password: TEMP }));
      await call('/api/admin/audit', { headers: { cookie: admin } });
      await call(`/api/admin/accounts/${b.id}/security-history`, { headers: { cookie: admin } });
      await call('/api/auth/logout', json({}, admin));

      const accounts = harness.app.get(AccountRepository, { strict: false });
      const dto = JSON.stringify([await accounts.findById(a.id), await accounts.findById(b.id), await accounts.findById(adminAccount.id), await accounts.findByAddress(a.address)]);
      const hashes = (await pool.query<{ password_hash: string }>('SELECT password_hash FROM account')).rows.map((row) => row.password_hash);
      expect(hashes.length).toBeGreaterThanOrEqual(3);

      const surfaces: [string, string][] = [
        ['thân phản hồi', bodies.join('\n')],
        ['log', logs.join('')],
        ['DTO tài khoản', dto],
        ['audit_entry', JSON.stringify((await pool.query('SELECT actor, target, action, result FROM audit_entry')).rows)],
        ['security_history', JSON.stringify((await pool.query('SELECT actor, kind FROM security_history')).rows)],
      ];
      for (const [name, text] of surfaces) {
        for (const secret of [PASSWORD, WRONG, NEW_PASSWORD, TEMP, 'temp1234', ...hashes]) expect(text.includes(secret), `${name} chứa một bí mật`).toBe(false);
        expect(text, name).not.toMatch(/\$argon2|\$2[aby]\$/);
      }
      // Đối chứng dương: phép quét thấy được một chuỗi có thật trong log và trong thân phản hồi, nên "không thấy bí mật" không phải do quét hỏng.
      expect(logs.join('')).toContain('request failed');
      expect(bodies.join('\n')).toContain(a.displayName);
      expect(logs.length).toBeGreaterThan(0);
      expect(bodies.length).toBeGreaterThan(10);
    } finally {
      spy.mockRestore();
    }
  });
});
