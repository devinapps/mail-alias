import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountDeleteService } from '../../src/accounts/account-delete.service';
import { AccountStateService } from '../../src/accounts/account-state.service';
import { SessionRepository } from '../../src/auth/session.repository';
import { AppError } from '../../src/common/errors/error-codes';
import { selectForUpdate, withTransaction } from '../../src/db/transaction';
import { AddressLock } from '../../src/provisioning/address-lock';
import type { ResourceLister } from '../../src/provisioning/cleanup/resource-lister';
import type { ResourceRemover } from '../../src/provisioning/cleanup/resource-remover';
import { seedAccount } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-20, DSN-1/RZ-29, RZ-31: admin enabled cuối cùng và khóa FOR UPDATE NOWAIT. PostgreSQL thật (createTestDatabase qua startHarness).
// Google không liên quan: lister và remover là bản thay báo "mọi bước dọn đạt".
const lister = { list: async () => ({ resources: [], unverified: [] }) } as unknown as ResourceLister;
const remover = { removeAll: async () => [] } as unknown as ResourceRemover;

describe('admin enabled cuối cùng (SPEC-2/R-10, R-08)', () => {
  let harness: Harness;
  let pool: Pool;
  let state: AccountStateService;
  let deleter: AccountDeleteService;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    const sessions = new SessionRepository(pool);
    state = new AccountStateService(pool, sessions);
    deleter = new AccountDeleteService(pool, new AddressLock(pool), sessions, lister, remover);
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    await pool.query('DELETE FROM session');
    await pool.query('DELETE FROM account');
  });

  const admin = async (fields: Record<string, unknown> = {}) => (await seedAccount(pool, { role: 'admin', hubId: null, ...fields })).account;
  const stateOf = async (id: string) => (await pool.query<{ state: string }>('SELECT state FROM account WHERE id = $1', [id])).rows[0]?.state;
  const rejection = async (run: Promise<unknown>): Promise<AppError> => {
    const error = await run.then(
      () => undefined,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  };

  it('SPEC-2/AC-104 admin enabled tự tắt login của mình: từ chối, tài khoản vẫn enabled', async () => {
    const self = await admin();
    await admin();
    const error = await rejection(state.disable(self.id, self.id));
    expect(error.getStatus()).toBe(409);
    expect(error.code).toBe('CANNOT_DISABLE_SELF');
    expect(await stateOf(self.id)).toBe('enabled');
  });

  it('SPEC-2/AC-105 admin enabled cuối cùng (admin khác disabled): tắt và xóa đều bị từ chối, vẫn enabled', async () => {
    const last = await admin();
    const other = await admin({ state: 'disabled' });
    const actor = await seedAccount(pool, { role: 'alias', hubId: null });
    const disable = await rejection(state.disable(last.id, other.id));
    expect(disable.getStatus()).toBe(409);
    expect(disable.code).toBe('LAST_ADMIN');
    const remove = await rejection(deleter.delete(actor.account.id, last.id, last.address));
    expect(remove.getStatus()).toBe(409);
    expect(remove.code).toBe('LAST_ADMIN');
    expect(await stateOf(last.id)).toBe('enabled');
  });

  it('SPEC-2/AC-126 hai admin enabled duy nhất tắt nhau cùng lúc: đúng một yêu cầu thành công, còn đúng một admin enabled', async () => {
    const a = await admin();
    const b = await admin();
    const results = await Promise.allSettled([state.disable(b.id, a.id), state.disable(a.id, b.id)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const { rows } = await pool.query<{ n: string }>("SELECT count(*) AS n FROM account WHERE role = 'admin' AND state = 'enabled'");
    expect(Number(rows[0]!.n)).toBe(1);
  });

  it('SPEC-2/AC-127 ba admin enabled, c đang xóa b và giữ khóa: a xóa c bị từ chối "đang xử lý", c vẫn enabled', async () => {
    const a = await admin();
    const b = await admin();
    const c = await admin();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    // Giao dịch của c đang xóa b: giữ khóa các dòng admin enabled.
    const holder = withTransaction(pool, async (tx) => {
      await selectForUpdate(tx, "SELECT id FROM account WHERE role = 'admin' AND state = 'enabled'");
      locked();
      await held;
    });
    await lockTaken;
    try {
      const error = await rejection(deleter.delete(a.id, c.id, c.address));
      expect(error.getStatus()).toBe(409);
      expect(error.code).toBe('PROCESSING');
      expect(await stateOf(c.id)).toBe('enabled');
      expect(await stateOf(b.id)).toBe('enabled');
    } finally {
      release();
      await holder;
    }
  });

  // Qua route thật: phiên đăng nhập thật, controller truyền session.accountId làm actor.
  const open = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, password: 'Aa1!aaaa' }),
    });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const disableOverHttp = (id: string, cookie: string) => fetch(`${harness.baseUrl}/api/admin/accounts/${id}/disable`, { method: 'POST', headers: { cookie } });

  it('SPEC-2/AC-104 qua HTTP: POST /api/admin/accounts/:id/disable của chính mình trả 409 CANNOT_DISABLE_SELF, vẫn enabled', async () => {
    const self = await admin();
    await admin();
    const response = await disableOverHttp(self.id, await open(self.address));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'CANNOT_DISABLE_SELF' });
    expect(await stateOf(self.id)).toBe('enabled');
  });

  // Admin cuối không tắt được qua HTTP bằng phiên của người khác (người gọi phải là admin enabled, tức đã có từ hai admin); chỉ kiểm guard không chặn nhầm.
  it('SPEC-2/AC-105 qua HTTP: hai admin enabled, a tắt b thành công (còn admin khác), b mất phiên nên không tắt lại a được', async () => {
    const a = await admin();
    const b = await admin();
    const cookieA = await open(a.address);
    const cookieB = await open(b.address);
    expect((await disableOverHttp(b.id, cookieA)).status).toBe(200);
    expect(await stateOf(b.id)).toBe('disabled');
    expect((await disableOverHttp(a.id, cookieB)).status).toBe(401);
    expect(await stateOf(a.id)).toBe('enabled');
  });

  it('SPEC-2/AC-128 hai admin enabled, mọi bước dọn đạt: a xóa login admin b, b bị xóa còn a vẫn enabled', async () => {
    const a = await admin();
    const b = await admin();
    await expect(deleter.delete(a.id, b.id, b.address)).resolves.toEqual({ deleted: true });
    expect(await stateOf(b.id)).toBeUndefined();
    expect(await stateOf(a.id)).toBe('enabled');
  });
});
