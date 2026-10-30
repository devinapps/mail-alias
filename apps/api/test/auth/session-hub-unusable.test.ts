import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

const PASSWORD = 'Aa1!aaaa';
const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

describe('request của alias đang có phiên khi mất hub dùng được (DSN-1/API-18, SPEC-1/R-08)', () => {
  let harness: Harness;
  let pool: Pool;
  let service: AlertIncidentService;
  let clock: { now(): Date };
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();
  const original = { now: undefined as undefined | (() => Date) };

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    service = harness.app.get(AlertIncidentService, { strict: false });
    clock = harness.app.get(SESSION_CLOCK, { strict: false });
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    original.now = clock.now;
    for (const table of ['alert_incident', 'login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    send.mockReset().mockResolvedValue(true);
    (service as unknown as { sender: unknown }).sender = { send };
  });
  afterEach(() => {
    clock.now = original.now!;
  });

  const setNow = (time: string) => {
    const at = T(time);
    clock.now = () => at;
  };
  const loginCookie = async (address: string) => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const request = async (cookie: string, time: string) => {
    setNow(time);
    const response = await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } });
    await service.settled();
    return response.status;
  };

  it('SPEC-1/AC-14 alias có phiên, hub bị đánh dấu không truy cập được: request trả 401, đăng nhập lại nhận 503, đúng một cảnh báo theo hub, không cảnh báo theo alias', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    const cookie = await loginCookie(account.address);
    expect(await request(cookie, '10:00:00')).toBe(200);

    await pool.query('UPDATE hub SET unreachable_since = $1 WHERE id = $2', [T('09:55:00'), hubId]);
    expect(await request(cookie, '10:00:00')).toBe(401);
    setNow('10:01:00');
    const again = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    expect(again.status).toBe(503);
    await service.settled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0])).not.toContain(account.address);
  });

  it('SPEC-1/AC-94 X và Y cùng hub H mang dấu, sáu request lúc 10:00, 10:20, 10:40: cả 6 trả 401, đúng một cảnh báo nêu tên hub, không email nêu tên X hay Y', async () => {
    const hubId = await seedHub(pool);
    const hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    const x = (await seedAccount(pool, { hubId })).account;
    const y = (await seedAccount(pool, { hubId })).account;
    const [cx, cy] = [await loginCookie(x.address), await loginCookie(y.address)];
    await pool.query('UPDATE hub SET unreachable_since = $1 WHERE id = $2', [T('09:55:00'), hubId]);
    for (const time of ['10:00:00', '10:20:00', '10:40:00']) {
      expect(await request(cx, time)).toBe(401);
      expect(await request(cy, time)).toBe(401);
    }
    expect(send).toHaveBeenCalledTimes(1);
    const mail = JSON.stringify(send.mock.calls[0]);
    expect(mail).toContain(hubAddress);
    expect(mail).not.toContain(x.address);
    expect(mail).not.toContain(y.address);
  });

  it('SPEC-1/AC-109 alias mất liên kết hub trong kho: mọi request 401; một cảnh báo nêu tên alias cho 10:00 tới 10:40 và một nữa cho 11:05', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    const cookie = await loginCookie(account.address);
    await pool.query('UPDATE account SET hub_id = NULL WHERE id = $1', [account.id]);
    for (const time of ['10:00:00', '10:20:00', '10:40:00', '11:05:00']) expect(await request(cookie, time)).toBe(401);
    expect(send).toHaveBeenCalledTimes(2);
    for (const call of send.mock.calls) expect(JSON.stringify(call)).toContain(account.address);
  });

  it('DSN-1/API-18 admin không cần hub: phiên admin không bị ảnh hưởng bởi hub nào', async () => {
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null });
    const cookie = await loginCookie(account.address);
    expect(await request(cookie, '10:00:00')).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });
});
