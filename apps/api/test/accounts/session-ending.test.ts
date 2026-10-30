import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import { SessionService } from '../../src/auth/session.service';
import { withTransaction } from '../../src/db/transaction';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';

// Mức hàm. Các endpoint tắt, bật, đổi hub, xóa và retire thuộc SPEC-2 và PLAN-3 phải gọi đúng các hàm này trong cùng giao dịch (DSN-1/RZ-10);
// khi PLAN-3 xong thì chạy lại với endpoint thật.
describe('kết thúc phiên đúng chỗ (SPEC-1/R-10, DSN-1/RZ-10)', () => {
  let harness: Harness;
  let pool: Pool;
  let accounts: AccountRepository;
  let sessions: SessionService;
  let hubA: string;
  let hubB: string;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    accounts = harness.app.get(AccountRepository, { strict: false });
    sessions = harness.app.get(SessionService, { strict: false });
    hubA = await seedHub(pool);
    hubB = await seedHub(pool);
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
  });

  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const open = async (fields = {}) => {
    const { account } = await seedAccount(pool, { hubId: hubA, ...fields });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return { account, cookie: cookieOf(response) };
  };
  const status = async (cookie: string) => (await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } })).status;

  it('SPEC-1/AC-17 đổi vai trò, đổi hub, rồi tắt tài khoản (mỗi lần một phiên mới): sau mỗi thay đổi phiên có trước đó trả 401', async () => {
    const { account } = await open();
    const steps: [string, (tx: Parameters<Parameters<typeof withTransaction>[1]>[0]) => Promise<void>][] = [
      ['đổi vai trò', (tx) => accounts.setRole(tx, account.id, 'admin')],
      ['đổi hub', (tx) => accounts.setHub(tx, account.id, hubB)],
      ['tắt', (tx) => accounts.setState(tx, account.id, 'disabled')],
    ];
    for (const [name, change] of steps) {
      // Phiên mới cho mỗi lần: đăng nhập lại (đưa tài khoản về trạng thái dùng được trước khi mở phiên).
      await pool.query("UPDATE account SET state = 'enabled', role = 'alias', hub_id = $2 WHERE id = $1", [account.id, hubA]);
      const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
      const cookie = cookieOf(response);
      expect(await status(cookie), `${name}: phiên mới dùng được`).toBe(200);
      await withTransaction(pool, async (tx) => {
        await change(tx);
        await sessions.endAll(tx, account.id);
      });
      expect(await status(cookie), `${name}: phiên cũ`).toBe(401);
    }
  });

  it('DSN-1/RZ-10 đổi display_name không kết thúc phiên (hàm không tự xóa phiên); endAll chỉ xóa phiên của đúng tài khoản', async () => {
    const mine = await open();
    const other = await open();
    await withTransaction(pool, (tx) => accounts.setDisplayName(tx, mine.account.id, 'Ten Moi'));
    expect(await status(mine.cookie)).toBe(200);
    await withTransaction(pool, (tx) => sessions.endAll(tx, mine.account.id));
    expect(await status(mine.cookie)).toBe(401);
    expect(await status(other.cookie)).toBe(200);
  });

  it('DSN-1/RZ-10 cập nhật và kết thúc phiên cùng giao dịch: giao dịch lỗi thì phiên còn nguyên và thuộc tính không đổi', async () => {
    const { account, cookie } = await open();
    await expect(
      withTransaction(pool, async (tx) => {
        await accounts.setRole(tx, account.id, 'admin');
        await sessions.endAll(tx, account.id);
        throw new Error('hủy');
      }),
    ).rejects.toThrow('hủy');
    expect(await status(cookie)).toBe(200);
    expect((await pool.query('SELECT role FROM account WHERE id = $1', [account.id])).rows[0].role).toBe('alias');
  });

  it('SPEC-1/AC-62 xóa cứng alias xóa phiên qua cascade; retire hub (endAllForHub) kết thúc phiên của mọi alias của hub, không đụng hub khác hay admin', async () => {
    const deleted = await open();
    await pool.query('DELETE FROM account WHERE id = $1', [deleted.account.id]);
    expect(await status(deleted.cookie)).toBe(401);

    const onA1 = await open({ hubId: hubA });
    const onA2 = await open({ hubId: hubA });
    const onB = await open({ hubId: hubB });
    const adminSide = await open({ role: 'admin', hubId: null });
    await withTransaction(pool, (tx) => sessions.endAllForHub(tx, hubA));
    expect(await status(onA1.cookie)).toBe(401);
    expect(await status(onA2.cookie)).toBe(401);
    expect(await status(onB.cookie)).toBe(200);
    expect(await status(adminSide.cookie)).toBe(200);
  });
});
