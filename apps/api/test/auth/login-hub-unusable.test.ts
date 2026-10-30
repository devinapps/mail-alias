import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import { AlertSender } from '../../src/alerts/alert-sender';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { CONFIG } from '../../src/common/config/config.module';
import { createLogger } from '../../src/common/logging/logger';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

const PASSWORD = 'Aa1!aaaa';
const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

describe('đăng nhập khi alias không có hub dùng được (SPEC-1/R-08, DSN-1/API-01, DSN-1/RZ-08)', () => {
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
  const login = (address: string, password: string) =>
    fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password }) });
  const body = async (response: Response) => (await response.json()) as { code: string; message: string };
  const sessions = async () => Number((await pool.query('SELECT count(*) FROM session')).rows[0].count);

  it('SPEC-1/AC-78 alias chưa gán hub đăng nhập đúng 3 lần lúc 10:00, 10:20, 10:40: cả 3 lần thấy "chưa thiết lập đúng", đúng một email nêu tên alias', async () => {
    const { account } = await seedAccount(pool, { hubId: null });
    for (const time of ['10:00:00', '10:20:00', '10:40:00']) {
      setNow(time);
      const response = await login(account.address, PASSWORD);
      expect(response.status).toBe(403);
      expect((await body(response)).code).toBe('ACCOUNT_NOT_SET_UP');
      expect(response.headers.get('set-cookie')).toBeNull();
      await service.settled();
    }
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0])).toContain(account.address);
    expect(await sessions()).toBe(0);
  });

  it('SPEC-1/AC-61 mọi hub không mạo danh được và alias chưa gán hub đăng nhập: hộp thư vận hành vẫn nhận cảnh báo', async () => {
    await seedHub(pool, { unreachable_since: new Date() });
    const { account } = await seedAccount(pool, { hubId: null });
    expect((await login(account.address, PASSWORD)).status).toBe(403);
    await service.settled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('SPEC-1/AC-12 hub mang dấu không truy cập được: 503 kèm mã tham chiếu, không phiên, cảnh báo theo hub không nêu tên alias', async () => {
    const hubId = await seedHub(pool, { unreachable_since: new Date() });
    const hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    const { account } = await seedAccount(pool, { hubId });
    const response = await login(account.address, PASSWORD);
    expect(response.status).toBe(503);
    const result = await body(response);
    expect(result.code).toBe('MAILBOX_UNAVAILABLE');
    expect(result.message).toMatch(/Mã tham chiếu: [0-9A-F]+/);
    expect(response.headers.get('set-cookie')).toBeNull();
    await service.settled();
    expect(send).toHaveBeenCalledTimes(1);
    const mail = JSON.stringify(send.mock.calls[0]);
    expect(mail).toContain(hubAddress);
    expect(mail).not.toContain(account.address);
    expect(await sessions()).toBe(0);
  });

  it('SPEC-1/AC-13 gửi cảnh báo lỗi: người dùng vẫn thấy cùng thông báo, lỗi gửi có trong log', async () => {
    const logger = createLogger().child({ component: 'alerts-test' });
    const error = vi.spyOn(logger, 'error');
    const failing = new AlertSender(harness.app.get(CONFIG, { strict: false }), testAddress('from'), { send: async () => Promise.reject(new Error('ses hỏng')) }, logger);
    (service as unknown as { sender: unknown }).sender = failing;
    const hubId = await seedHub(pool, { unreachable_since: new Date() });
    const { account } = await seedAccount(pool, { hubId });
    const response = await login(account.address, PASSWORD);
    expect(response.status).toBe(503);
    expect((await body(response)).code).toBe('MAILBOX_UNAVAILABLE');
    await service.settled();
    expect(error).toHaveBeenCalled();
  });

  it('SPEC-1/R-08 hub bị tắt cũng là không có hub dùng được (403); mật khẩu sai vẫn là thất bại chung và không cảnh báo; không đếm vào khóa tạm', async () => {
    const disabled = await seedHub(pool, { state: 'disabled' });
    const { account } = await seedAccount(pool, { hubId: disabled });
    for (let i = 0; i < 6; i += 1) expect((await login(account.address, PASSWORD)).status).toBe(403);
    expect((await pool.query('SELECT 1 FROM login_failure')).rowCount).toBe(0);
    const wrong = await login(account.address, 'Sai1!sai');
    expect(wrong.status).toBe(401);
    expect((await body(wrong)).code).toBe('INVALID_CREDENTIALS');
    await service.settled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('SPEC-1/R-08 tài khoản bị tắt hoặc mật khẩu sai không lộ tình trạng hub: vẫn thất bại chung 401 và không cảnh báo', async () => {
    const { account } = await seedAccount(pool, { hubId: null, state: 'disabled' });
    expect((await login(account.address, PASSWORD)).status).toBe(401);
    await service.settled();
    expect(send).not.toHaveBeenCalled();
  });
});
