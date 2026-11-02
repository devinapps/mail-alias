import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
type Entry = { actor: string; target: string; at: string; sourceIp: string | null; action: string; result: string };

describe('xem nhật ký audit (DSN-1/API-11, DSN-1/RZ-19, SPEC-1/R-19)', () => {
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

  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const login = async (role: 'admin' | 'alias') => {
    const { account } = await seedAccount(pool, { role, hubId: role === 'alias' ? hubId : null });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return { account, cookie: cookieOf(response) };
  };
  // Ghi trực tiếp với `at` tùy ý (bảng chỉ thêm, nhưng chủ bảng được INSERT): dữ liệu thử cho các mốc giờ cụ thể.
  const insert = async (actor: string, target: string, at: string, action = 'login', result = 'success', ip: string | null = '203.0.113.5') =>
    pool.query('INSERT INTO audit_entry (actor, target, at, source_ip, action, result) VALUES ($1, $2, $3, $4, $5, $6)', [actor, target, at, ip, action, result]);
  const query = (cookie: string, qs = '') => fetch(`${harness.baseUrl}/api/admin/audit${qs}`, { headers: { cookie } });
  const list = async (cookie: string, qs = '') => {
    const response = await query(cookie, qs);
    expect(response.status, qs).toBe(200);
    return (await response.json()) as Entry[];
  };
  const unique = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2)}@example.invalid`;

  it('SPEC-1/AC-40 lọc theo alias A và ngày 26/10/2026 (giờ Việt Nam) trả đúng một bản ghi lúc 23:30; sửa và xóa bị từ chối (404)', async () => {
    const adminSide = await login('admin');
    const a = unique('a');
    const b = unique('b');
    await insert(a, a, '2026-10-26T16:30:00Z'); // 23:30 ngày 26/10 giờ Việt Nam
    await insert(a, a, '2026-10-26T18:00:00Z'); // 01:00 ngày 27/10 giờ Việt Nam
    await insert(b, b, '2026-10-26T03:00:00Z'); // 10:00 ngày 26/10 giờ Việt Nam
    const result = await list(adminSide.cookie, `?account=${encodeURIComponent(a)}&from=2026-10-26&to=2026-10-26`);
    expect(result.map((entry) => entry.at)).toEqual(['2026-10-26T16:30:00.000Z']);
    expect(result[0]).toEqual({ actor: a, target: a, at: '2026-10-26T16:30:00.000Z', sourceIp: '203.0.113.5', action: 'login', result: 'success' });

    for (const method of ['PUT', 'PATCH', 'DELETE', 'POST']) {
      for (const path of ['/api/admin/audit', '/api/admin/audit/1']) {
        const response = await fetch(`${harness.baseUrl}${path}`, { method, headers: { cookie: adminSide.cookie, 'content-type': 'application/json' }, body: method === 'DELETE' ? undefined : '{}' });
        expect(response.status, `${method} ${path}`).toBe(404);
      }
    }
    expect((await pool.query('SELECT 1 FROM audit_entry WHERE actor = $1', [a])).rowCount).toBe(2);
  });

  it('SPEC-1/AC-41 alias gọi xem nhật ký audit bị 403; không phiên 401', async () => {
    const alias = await login('alias');
    expect((await query(alias.cookie)).status).toBe(403);
    expect((await fetch(`${harness.baseUrl}/api/admin/audit`)).status).toBe(401);
  });

  // PLAN-5/TK-11: nghiệm thu SPEC-4 trên đường xem nhật ký đã có từ PLAN-2/TK-18 (cùng hành vi với SPEC-1/AC-40, AC-41).
  it('SPEC-4/AC-85 bản ghi 23:30 UTC ngày 01/11/2026 của alias A xuất hiện ở lọc ngày 02/11/2026 theo giờ Việt Nam và ở lọc theo tài khoản A, không xuất hiện ở lọc ngày 01/11', async () => {
    const adminSide = await login('admin');
    const a = unique('a');
    await insert(a, a, '2026-11-01T23:30:00Z');
    const byDay = (await list(adminSide.cookie, '?from=2026-11-02&to=2026-11-02')).filter((entry) => entry.actor === a);
    expect(byDay.map((entry) => entry.at)).toEqual(['2026-11-01T23:30:00.000Z']);
    expect((await list(adminSide.cookie, `?account=${encodeURIComponent(a)}`)).map((entry) => entry.at)).toEqual(['2026-11-01T23:30:00.000Z']);
    expect((await list(adminSide.cookie, `?account=${encodeURIComponent(a)}&from=2026-11-01&to=2026-11-01`)).filter((entry) => entry.actor === a)).toEqual([]);
  });

  it('SPEC-4/AC-52 admin sửa hoặc xóa nhật ký bị từ chối và bản ghi không đổi', async () => {
    const adminSide = await login('admin');
    const a = unique('a');
    await insert(a, a, '2026-11-01T23:30:00Z');
    const before = (await pool.query('SELECT * FROM audit_entry WHERE actor = $1', [a])).rows;
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const response = await fetch(`${harness.baseUrl}/api/admin/audit`, { method, headers: { cookie: adminSide.cookie, 'content-type': 'application/json' }, body: method === 'DELETE' ? undefined : JSON.stringify({ result: 'failure' }) });
      expect(response.status, method).toBe(404);
    }
    expect((await pool.query('SELECT * FROM audit_entry WHERE actor = $1', [a])).rows).toEqual(before);
  });

  it('SPEC-4/AC-53 alias mở nhật ký bị từ chối (403) và không nhận bản ghi nào', async () => {
    const alias = await login('alias');
    const response = await query(alias.cookie);
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain('actor');
  });

  it('DSN-1/API-11 ngày theo múi giờ công ty, biên chính xác: 00:00 ngày 27/10 giờ Việt Nam (17:00 UTC ngày 26/10) thuộc ngày 27, không thuộc ngày 26', async () => {
    const adminSide = await login('admin');
    const x = unique('x');
    await insert(x, x, '2026-10-26T16:59:59Z');
    await insert(x, x, '2026-10-26T17:00:00Z');
    await insert(x, x, '2026-10-27T16:59:59Z');
    await insert(x, x, '2026-10-27T17:00:00Z');
    const q = (from: string, to: string) => list(adminSide.cookie, `?account=${encodeURIComponent(x)}&from=${from}&to=${to}`);
    expect((await q('2026-10-26', '2026-10-26')).map((entry) => entry.at)).toEqual(['2026-10-26T16:59:59.000Z']);
    expect((await q('2026-10-27', '2026-10-27')).map((entry) => entry.at)).toEqual(['2026-10-27T16:59:59.000Z', '2026-10-26T17:00:00.000Z']);
    expect(await q('2026-10-26', '2026-10-27')).toHaveLength(3);
    expect((await q('2026-10-28', '2026-10-28')).map((entry) => entry.at)).toEqual(['2026-10-27T17:00:00.000Z']);
  });

  it('DSN-1/API-11 lọc account khớp cả actor lẫn target (địa chỉ chuẩn hóa), chỉ from hoặc chỉ to cũng được, mới nhất trước, phân trang limit và offset', async () => {
    const adminSide = await login('admin');
    const t = unique('t');
    const other = unique('o');
    await insert(adminSide.account.address, t, '2026-03-01T01:00:00Z', 'password_reset');
    await insert(t, t, '2026-03-02T01:00:00Z');
    await insert(other, other, '2026-03-03T01:00:00Z');
    await insert(t, t, '2026-03-04T01:00:00Z');
    const mine = await list(adminSide.cookie, `?account=${encodeURIComponent(` ${t.toUpperCase()} `)}`);
    expect(mine.map((entry) => entry.at)).toEqual(['2026-03-04T01:00:00.000Z', '2026-03-02T01:00:00.000Z', '2026-03-01T01:00:00.000Z']);
    expect((await list(adminSide.cookie, `?account=${encodeURIComponent(t)}&from=2026-03-02`)).map((entry) => entry.at)).toEqual(['2026-03-04T01:00:00.000Z', '2026-03-02T01:00:00.000Z']);
    expect((await list(adminSide.cookie, `?account=${encodeURIComponent(t)}&to=2026-03-02`)).map((entry) => entry.at)).toEqual(['2026-03-02T01:00:00.000Z', '2026-03-01T01:00:00.000Z']);
    expect((await list(adminSide.cookie, `?account=${encodeURIComponent(t)}&limit=1&offset=1`)).map((entry) => entry.at)).toEqual(['2026-03-02T01:00:00.000Z']);
    expect(await list(adminSide.cookie, `?account=${encodeURIComponent(t)}&offset=50`)).toEqual([]);
  });

  it('DSN-1/API-11 tham số sai bị 400: ngày không hợp lệ, from sau to, limit hoặc offset ngoài khoảng', async () => {
    const adminSide = await login('admin');
    for (const bad of ['?from=2026-13-01', '?from=26/10/2026', '?to=2026-02-30', '?from=0000-01-01', '?from=2026-10-27&to=2026-10-26', '?limit=0', '?limit=1000', '?offset=-1', '?limit=x', '?account=']) {
      expect((await query(adminSide.cookie, bad)).status, bad).toBe(400);
    }
  });

  it('SPEC-1/R-19 bản ghi do chính app ghi (đăng nhập) xem được và không chứa mật khẩu; source_ip có thể rỗng (null)', async () => {
    const adminSide = await login('admin');
    const entries = await list(adminSide.cookie, `?account=${encodeURIComponent(adminSide.account.address)}`);
    expect(entries.some((entry) => entry.action === 'login' && entry.result === 'success' && entry.sourceIp === '127.0.0.1')).toBe(true);
    expect(JSON.stringify(entries)).not.toContain(PASSWORD);
    const nobody = unique('n');
    await insert('he-thong', nobody, '2026-03-05T01:00:00Z', 'cleanup', 'success', null);
    expect((await list(adminSide.cookie, `?account=${encodeURIComponent(nobody)}`))[0]!.sourceIp).toBeNull();
  });
});
