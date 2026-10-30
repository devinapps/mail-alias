import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';

describe('cấp và thu hồi vai trò admin (DSN-1/API-09, API-10, DSN-1/RZ-17, SPEC-1/R-17)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let testStart: Date;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    hubId = await seedHub(pool);
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    // Mỗi test bắt đầu với đúng các admin của chính nó: xóa mọi tài khoản cũ (cascade phiên, lịch sử).
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    testStart = (await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  });

  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const login = async (address: string) =>
    cookieOf(await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) }));
  const admin = async (fields = {}) => {
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null, ...fields });
    return { account, cookie: await login(account.address) };
  };
  const alias = async (fields = {}) => {
    const { account } = await seedAccount(pool, { hubId, ...fields });
    return { account, cookie: await login(account.address) };
  };
  const grant = (cookie: string, id: string, body?: unknown) =>
    fetch(`${harness.baseUrl}/api/admin/accounts/${id}/admin-role`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body ?? {}) });
  const revoke = (cookie: string, id: string) => fetch(`${harness.baseUrl}/api/admin/accounts/${id}/admin-role`, { method: 'DELETE', headers: { cookie } });
  const whoami = (cookie: string) => fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } });
  const roleOf = async (id: string) => (await pool.query<{ role: string }>('SELECT role FROM account WHERE id = $1', [id])).rows[0]!.role;
  const shape = async (response: Response) => (await response.json()) as Record<string, unknown>;
  const audits = async () => (await pool.query<{ actor: string; target: string; action: string; result: string }>("SELECT actor, target, action, result FROM audit_entry WHERE action = 'role_change' AND at >= $1", [testStart])).rows;

  it('SPEC-1/AC-33 admin tự thu hồi (và tự cấp) vai trò của chính mình bị từ chối 403, vai trò giữ nguyên', async () => {
    const a = await admin();
    await admin();
    expect((await revoke(a.cookie, a.account.id)).status).toBe(403);
    expect((await grant(a.cookie, a.account.id)).status).toBe(403);
    expect(await roleOf(a.account.id)).toBe('admin');
    expect((await whoami(a.cookie)).status).toBe(200);
  });

  it('SPEC-1/AC-34 hai admin A và B thu hồi chéo cùng lúc: đúng một lần thành công, lần kia bị từ chối, còn đúng một admin; hai request thật sự chờ khóa của nhau', async () => {
    // Hai admin đều có hub (trước đây là alias): admin không hub là login chỉ admin nên không thu hồi được (SPEC-1/AC-86).
    const a = await admin({ hubId });
    const b = await admin({ hubId });
    // Giữ khóa hai dòng admin ở một giao dịch riêng để cả hai request chắc chắn chồng lên nhau, rồi nhả: kết quả không còn phụ thuộc thời điểm.
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query("SELECT id FROM account WHERE role = 'admin' ORDER BY id FOR UPDATE");
      const pending = Promise.all([revoke(a.cookie, b.account.id), revoke(b.cookie, a.account.id)]);
      const deadline = Date.now() + 15_000;
      for (;;) {
        const waiting = Number((await pool.query("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE%'")).rows[0].count);
        if (waiting >= 2) break;
        if (Date.now() > deadline) throw new Error('hai request không cùng chờ khóa');
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      await holder.query('COMMIT');
      const [fromA, fromB] = await pending;
      const statuses = [fromA.status, fromB.status];
      expect(statuses.filter((status) => status === 200), `${statuses}`).toHaveLength(1);
      expect(statuses.filter((status) => status === 403 || status === 409)).toHaveLength(1);
    } finally {
      await holder.query('ROLLBACK').catch(() => undefined);
      holder.release();
    }
    expect(Number((await pool.query("SELECT count(*) FROM account WHERE role = 'admin'")).rows[0].count)).toBe(1);
  });

  it('SPEC-1/R-17 một admin duy nhất thu hồi người không phải admin: 200 changed:false (không phải 409 admin cuối); cấp cho admin đã có hub không cần xác nhận: 200 changed:false', async () => {
    const solo = await admin();
    const d = await alias();
    const revoked = await revoke(solo.cookie, d.account.id);
    expect(revoked.status).toBe(200);
    expect(await shape(revoked)).toEqual({ changed: false });
    const other = await admin({ hubId });
    const granted = await grant(solo.cookie, other.account.id);
    expect(granted.status).toBe(200);
    expect(await shape(granted)).toEqual({ changed: false });
  });

  it('SPEC-1/AC-35 cấp cho alias đang dùng (có hub) mà chưa xác nhận: 409 yêu cầu xác nhận, vai trò chưa đổi', async () => {
    const a = await admin();
    const c = await alias();
    const response = await grant(a.cookie, c.account.id, { confirmed: false });
    expect(response.status).toBe(409);
    expect(await shape(response)).toMatchObject({ details: { confirmationRequired: true } });
    expect(await roleOf(c.account.id)).toBe('alias');
    expect((await whoami(c.cookie)).status).toBe(200);
  });

  it('SPEC-1/AC-87 gọi bỏ qua giao diện không gửi xác nhận (thân rỗng, thiếu trường, confirmed không phải true): vẫn 409, vai trò chưa đổi', async () => {
    const a = await admin();
    const c = await alias();
    expect((await grant(a.cookie, c.account.id)).status).toBe(409);
    expect((await grant(a.cookie, c.account.id, { confirmed: 'true' })).status).toBe(400);
    expect((await grant(a.cookie, c.account.id, { confirmed: 1 })).status).toBe(400);
    expect((await grant(a.cookie, c.account.id, { confirmed: true, extra: 1 })).status).toBe(400);
    expect(await roleOf(c.account.id)).toBe('alias');
  });

  it('SPEC-1/AC-36 A xác nhận: C thành admin, phiên cũ của C trả 401, C giữ địa chỉ và slot trên hub H; đúng một bản ghi audit', async () => {
    const a = await admin();
    const c = await alias();
    const before = (await pool.query('SELECT address, hub_id, display_name, state FROM account WHERE id = $1', [c.account.id])).rows[0];
    const load = (await pool.query('SELECT stored_load FROM hub WHERE id = $1', [hubId])).rows[0];
    const response = await grant(a.cookie, c.account.id, { confirmed: true });
    expect(response.status).toBe(200);
    expect(await shape(response)).toEqual({ changed: true });
    expect(await roleOf(c.account.id)).toBe('admin');
    expect((await whoami(c.cookie)).status).toBe(401);
    expect((await pool.query('SELECT address, hub_id, display_name, state FROM account WHERE id = $1', [c.account.id])).rows[0]).toEqual(before);
    expect((await pool.query('SELECT stored_load FROM hub WHERE id = $1', [hubId])).rows[0]).toEqual(load);
    expect(await audits()).toEqual([{ actor: a.account.address, target: c.account.address, action: 'role_change', result: 'granted' }]);
  });

  it('SPEC-1/AC-37 alias gọi chức năng cấp (và thu hồi) vai trò admin bị 403; không phiên 401', async () => {
    const caller = await alias();
    const target = await alias();
    expect((await grant(caller.cookie, target.account.id, { confirmed: true })).status).toBe(403);
    expect((await revoke(caller.cookie, target.account.id)).status).toBe(403);
    expect(await roleOf(target.account.id)).toBe('alias');
    expect((await fetch(`${harness.baseUrl}/api/admin/accounts/${target.account.id}/admin-role`, { method: 'DELETE' })).status).toBe(401);
  });

  it('SPEC-1/AC-85 cấp cho người đã là admin và thu hồi của người không phải admin: 200 changed:false, vai trò và phiên không đổi, không audit', async () => {
    const a = await admin();
    const b = await admin();
    await admin();
    const d = await alias();
    const granted = await grant(a.cookie, b.account.id);
    expect(granted.status).toBe(200);
    expect(await shape(granted)).toEqual({ changed: false });
    const revoked = await revoke(a.cookie, d.account.id);
    expect(revoked.status).toBe(200);
    expect(await shape(revoked)).toEqual({ changed: false });
    expect(await roleOf(b.account.id)).toBe('admin');
    expect(await roleOf(d.account.id)).toBe('alias');
    expect((await whoami(b.cookie)).status).toBe(200);
    expect((await whoami(d.cookie)).status).toBe(200);
    expect(await audits()).toEqual([]);
  });

  it('SPEC-1/AC-86 thu hồi login chỉ admin (không hub) bị 409; cấp cho tài khoản không tồn tại bị 404 (kể cả id không phải uuid); B vẫn là admin', async () => {
    const a = await admin();
    const b = await admin();
    await admin();
    expect((await revoke(a.cookie, b.account.id)).status).toBe(409);
    expect((await grant(a.cookie, randomUUID(), { confirmed: true })).status).toBe(404);
    expect((await grant(a.cookie, 'nobody@company-domain', { confirmed: true })).status).toBe(404);
    expect((await revoke(a.cookie, randomUUID())).status).toBe(404);
    expect(await roleOf(b.account.id)).toBe('admin');
  });

  it('SPEC-1/R-17 thu hồi admin có hub (trước đây là alias): thành alias giữ hub, mọi phiên của đích kết thúc, một bản ghi audit', async () => {
    const a = await admin();
    const b = await admin({ hubId });
    expect((await whoami(b.cookie)).status).toBe(200);
    const response = await revoke(a.cookie, b.account.id);
    expect(response.status).toBe(200);
    expect(await shape(response)).toEqual({ changed: true });
    expect(await roleOf(b.account.id)).toBe('alias');
    expect((await pool.query('SELECT hub_id FROM account WHERE id = $1', [b.account.id])).rows[0].hub_id).toBe(hubId);
    expect((await whoami(b.cookie)).status).toBe(401);
    expect(await audits()).toEqual([{ actor: a.account.address, target: b.account.address, action: 'role_change', result: 'revoked' }]);
  });

  it('SPEC-1/R-17 cấp cho alias chưa có hub không cần xác nhận (không phải "alias đang dùng")', async () => {
    const a = await admin();
    const c = await alias({ hubId: null });
    const response = await grant(a.cookie, c.account.id);
    expect(response.status).toBe(200);
    expect(await roleOf(c.account.id)).toBe('admin');
  });
});
