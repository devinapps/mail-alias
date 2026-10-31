import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withTransaction } from '../../src/db/transaction';
import { MailIndexRepository } from '../../src/mail-index/mail-index.repository';
import { initialStates } from '../../src/mail-index/state-writer';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';

interface AccountRow {
  state: string;
  role: string;
  hub_id: string | null;
  display_name: string;
  password_hash: string;
  password_version: string;
  migrated_disabled: boolean;
  disabled_before_move: boolean;
}

// Tắt và bật lại login (DSN-1/API-35, API-36, RZ-31, SPEC-2/R-10) trên PostgreSQL thật và AppModule thật.
describe('tắt và bật lại login (SPEC-2/R-10)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool);
  });

  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const login = (address: string, password = PASSWORD) =>
    fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password }) });
  const open = async (address: string) => {
    const response = await login(address);
    expect(response.status).toBe(200);
    return cookieOf(response);
  };
  const whoami = async (cookie: string) => (await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } })).status;
  const act = (action: 'disable' | 'enable', id: string, cookie?: string) =>
    fetch(`${harness.baseUrl}/api/admin/accounts/${id}/${action}`, { method: 'POST', headers: cookie ? { cookie } : {} });
  const row = async (id: string) =>
    (await pool.query<AccountRow>('SELECT state, role, hub_id, display_name, password_hash, password_version, migrated_disabled, disabled_before_move FROM account WHERE id = $1', [id])).rows[0]!;
  const sessionCount = async (id: string) => Number((await pool.query<{ n: string }>('SELECT count(*) AS n FROM session WHERE account_id = $1', [id])).rows[0]!.n);
  const adminCookie = async () => open((await seedAccount(pool, { role: 'admin', hubId: null })).account.address);

  it('SPEC-2/AC-29 alias enabled có 2 phiên: tắt login trả 200 {state: disabled}, cả 2 phiên 401 ở request tiếp theo, đăng nhập bị từ chối, danh sách đánh dấu disabled', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId });
    const first = await open(account.address);
    const second = await open(account.address);
    expect(await sessionCount(account.id)).toBe(2);
    expect(await whoami(first)).toBe(200);

    const response = await act('disable', account.id, cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'disabled' });

    expect(await whoami(first)).toBe(401);
    expect(await whoami(second)).toBe(401);
    expect(await sessionCount(account.id)).toBe(0);
    const relogin = await login(account.address);
    expect(relogin.status).toBe(401);
    expect(relogin.headers.get('set-cookie')).toBeNull();
    const list = (await (await fetch(`${harness.baseUrl}/api/admin/accounts?filter=${encodeURIComponent(account.address)}`, { headers: { cookie } })).json()) as {
      items: { id: string; state: string }[];
    };
    expect(list.items).toEqual([expect.objectContaining({ id: account.id, state: 'disabled' })]);
  });

  it('SPEC-2/AC-29 DELETE session cùng giao dịch với UPDATE state: xóa phiên lỗi thì state vẫn enabled và phiên còn nguyên', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId });
    const session = await open(account.address);
    await pool.query(`CREATE FUNCTION fail_session_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'session delete failed'; END $$`);
    await pool.query('CREATE TRIGGER fail_session_delete BEFORE DELETE ON session FOR EACH ROW EXECUTE FUNCTION fail_session_delete()');
    try {
      const response = await act('disable', account.id, cookie);
      expect(response.status).toBe(500);
    } finally {
      await pool.query('DROP TRIGGER fail_session_delete ON session');
      await pool.query('DROP FUNCTION fail_session_delete()');
    }
    expect((await row(account.id)).state).toBe('enabled');
    expect(await sessionCount(account.id)).toBe(1);
    expect(await whoami(session)).toBe(200);
  });

  it('SPEC-2/AC-30 alias disabled: tắt không đụng hub hay địa chỉ, alias vẫn nằm trong danh sách nhận thư của hub và thư gửi tới địa chỉ alias vẫn có trạng thái đầu cho alias', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId });
    const hubBefore = (await pool.query('SELECT * FROM hub WHERE id = $1', [hubId])).rows[0];
    expect((await act('disable', account.id, cookie)).status).toBe(200);
    expect((await pool.query('SELECT * FROM hub WHERE id = $1', [hubId])).rows[0]).toEqual(hubBefore);
    const after = await row(account.id);
    expect(after).toMatchObject({ state: 'disabled', hub_id: hubId });

    const aliases = await withTransaction(pool, (tx) => new MailIndexRepository().aliasesOfHub(tx, hubId));
    expect(aliases.map((alias) => alias.id)).toContain(account.id);
    const states = initialStates(
      { id: 'm1', threadId: 't1', internalDate: Date.UTC(2026, 0, 1), labels: ['INBOX', 'UNREAD'], to: [account.address], cc: [], deliveredTo: [], from: null },
      aliases,
      new Set(),
    );
    expect(states).toEqual([expect.objectContaining({ aliasId: account.id, read: false, view: 'active' })]);
  });

  it('SPEC-2/AC-31 alias disabled, admin bật lại: 200 {state: enabled}, đăng nhập bằng mật khẩu cũ, dữ liệu tài khoản như trước, hai cờ migrated_disabled và disabled_before_move bị xóa', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId });
    expect((await act('disable', account.id, cookie)).status).toBe(200);
    await pool.query('UPDATE account SET migrated_disabled = true, disabled_before_move = true WHERE id = $1', [account.id]);
    const before = await row(account.id);

    const response = await act('enable', account.id, cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'enabled' });

    const after = await row(account.id);
    expect(after).toEqual({ ...before, state: 'enabled', migrated_disabled: false, disabled_before_move: false });
    const relogin = await login(account.address);
    expect(relogin.status).toBe(200);
    expect(await whoami(cookieOf(relogin))).toBe(200);
  });

  it('SPEC-2/AC-32 alias disabled, admin tắt lại: 409, không đổi gì (state và hai cờ giữ nguyên)', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId, state: 'disabled' });
    await pool.query('UPDATE account SET migrated_disabled = true, disabled_before_move = true WHERE id = $1', [account.id]);
    const before = await row(account.id);
    const response = await act('disable', account.id, cookie);
    expect(response.status).toBe(409);
    expect(await row(account.id)).toEqual(before);
  });

  it('SPEC-2/AC-33 alias enabled có phiên, admin bật lại: 409, không đổi gì (state, cờ, phiên còn nguyên)', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId });
    const session = await open(account.address);
    const before = await row(account.id);
    const response = await act('enable', account.id, cookie);
    expect(response.status).toBe(409);
    expect(await row(account.id)).toEqual(before);
    expect(await sessionCount(account.id)).toBe(1);
    expect(await whoami(session)).toBe(200);
  });

  it('SPEC-2/AC-34 tài khoản ở clean-up pending, admin tắt: 409, trạng thái vẫn cleanup_pending', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId, state: 'cleanup_pending' });
    const before = await row(account.id);
    expect((await act('disable', account.id, cookie)).status).toBe(409);
    expect(await row(account.id)).toEqual(before);
  });

  it('SPEC-2/AC-69 alias setup incomplete, admin tắt login: 409, trạng thái vẫn setup_incomplete', async () => {
    const cookie = await adminCookie();
    const { account } = await seedAccount(pool, { hubId, state: 'setup_incomplete' });
    const before = await row(account.id);
    expect((await act('disable', account.id, cookie)).status).toBe(409);
    expect(await row(account.id)).toEqual(before);
    expect((await row(account.id)).state).toBe('setup_incomplete');
  });

  it('SPEC-2/AC-70 tài khoản ở clean-up pending, admin bật lại login: 409, trạng thái vẫn cleanup_pending (setup incomplete cũng bị từ chối)', async () => {
    const cookie = await adminCookie();
    const cleanup = (await seedAccount(pool, { hubId, state: 'cleanup_pending' })).account;
    const setup = (await seedAccount(pool, { hubId, state: 'setup_incomplete' })).account;
    const beforeCleanup = await row(cleanup.id);
    const beforeSetup = await row(setup.id);
    expect((await act('enable', cleanup.id, cookie)).status).toBe(409);
    expect((await act('enable', setup.id, cookie)).status).toBe(409);
    expect(await row(cleanup.id)).toEqual(beforeCleanup);
    expect(await row(setup.id)).toEqual(beforeSetup);
    expect((await row(cleanup.id)).state).toBe('cleanup_pending');
  });

  it('SPEC-2/AC-90 admin tắt một alias: nhật ký audit có đúng một bản ghi cho việc tắt (actor là admin, target là id đích, result success)', async () => {
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const cookie = await open(admin.address);
    const { account } = await seedAccount(pool, { hubId });
    const startedAt = new Date(Date.now() - 1000);
    expect((await act('disable', account.id, cookie)).status).toBe(200);
    const audits = (await pool.query<{ actor: string; target: string; result: string }>("SELECT actor, target, result FROM audit_entry WHERE action = 'account_disable' AND target = $1 AND at >= $2", [account.id, startedAt])).rows;
    expect(audits).toEqual([{ actor: admin.address, target: account.id, result: 'success' }]);
  });

  it('SPEC-2/AC-29 id không tồn tại hoặc không phải uuid: 404; phiên alias 403 và không có phiên 401, không đổi gì', async () => {
    const cookie = await adminCookie();
    expect((await act('disable', randomUUID(), cookie)).status).toBe(404);
    expect((await act('enable', 'khong-phai-uuid', cookie)).status).toBe(404);
    const target = (await seedAccount(pool, { hubId })).account;
    const aliasCookie = await open((await seedAccount(pool, { hubId })).account.address);
    expect((await act('disable', target.id, aliasCookie)).status).toBe(403);
    expect((await act('disable', target.id)).status).toBe(401);
    expect((await row(target.id)).state).toBe('enabled');
  });
});
