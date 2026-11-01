import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { HubReachabilityModule } from '../../src/health/health.module';
import type { DelegationCheckResult } from '../../src/health/delegation-check.service';
import { type CheckInput, HubReachabilityService } from '../../src/health/hub-reachability.service';
import { GOOGLE_SCOPES, type GoogleScope } from '../../src/google/scopes';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

const PASSWORD = 'Aa1!aaaa';
const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

type Result = Omit<CheckInput, 'hubId' | 'source'>;
const OK: Result = { impersonation: true, hubExists: true, gmail: true, calendar: true, drive: true };

describe('dấu hub không truy cập được (SPEC-1/T-07, SPEC-1/R-08, DSN-1/RZ-08, DSN-1/DM-15)', () => {
  let harness: Harness;
  let pool: Pool;
  let service: HubReachabilityService;
  let alerts: AlertIncidentService;
  let clock: { now(): Date };
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();
  const original = { now: undefined as undefined | (() => Date) };

  beforeAll(async () => {
    harness = await startHarness([HubReachabilityModule]);
    pool = harness.pool;
    service = harness.app.get(HubReachabilityService, { strict: false });
    alerts = harness.app.get(AlertIncidentService, { strict: false });
    clock = harness.app.get(SESSION_CLOCK, { strict: false });
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    original.now = clock.now;
    for (const table of ['alert_incident', 'login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    send.mockReset().mockResolvedValue(true);
    (alerts as unknown as { sender: unknown }).sender = { send };
  });
  afterEach(() => {
    clock.now = original.now!;
  });

  const at = (time: string) => {
    const when = T(time);
    clock.now = () => when;
  };
  const check = async (time: string, hubId: string, source: 'auto' | 'manual', result: Partial<Result>) => {
    at(time);
    const outcome = await service.applyCheck({ hubId, source, ...OK, ...result });
    await alerts.settled();
    return outcome;
  };
  const marked = async (hubId: string) => (await pool.query<{ unreachable_since: Date | null }>('SELECT unreachable_since FROM hub WHERE id = $1', [hubId])).rows[0]!.unreachable_since;
  const streak = async (hubId: string) => (await pool.query<{ gmail_fail_streak: number }>('SELECT gmail_fail_streak FROM hub WHERE id = $1', [hubId])).rows[0]!.gmail_fail_streak;
  const login = async (address: string, time: string) => {
    at(time);
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    await alerts.settled();
    return response;
  };
  const request = async (cookie: string, time: string) => {
    at(time);
    const response = await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie } });
    await alerts.settled();
    return response.status;
  };
  const cookieOf = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  const fixture = async (fields: Record<string, unknown> = {}) => {
    const hubId = await seedHub(pool, fields);
    const { account } = await seedAccount(pool, { hubId });
    return { hubId, account };
  };

  it('SPEC-1/AC-98 hub mang dấu, lượt tự động kế tiếp đạt: dấu được gỡ, chuỗi lỗi Gmail về 0; đăng nhập mở phiên', async () => {
    const { hubId, account } = await fixture({ unreachable_since: T('09:00:00'), gmail_fail_streak: 3 });
    const outcome = await check('10:00:00', hubId, 'auto', {});
    expect(outcome).toMatchObject({ cleared: true, marked: false });
    expect(await marked(hubId)).toBeNull();
    expect(await streak(hubId)).toBe(0);
    expect((await login(account.address, '10:01:00')).status).toBe(200);
  });

  it('SPEC-1/AC-99 admin chạy tay đạt với hub mang dấu: gỡ dấu, alias của hub vào được; chạy tay lỗi mạo danh với hub chưa mang dấu: đặt dấu, alias bị từ chối 503', async () => {
    const h = await fixture({ unreachable_since: T('09:00:00') });
    await check('10:00:00', h.hubId, 'manual', {});
    expect(await marked(h.hubId)).toBeNull();
    expect((await login(h.account.address, '10:01:00')).status).toBe(200);

    const k = await fixture();
    await check('10:02:00', k.hubId, 'manual', { impersonation: false, gmail: false });
    expect(await marked(k.hubId)).toEqual(T('10:02:00'));
    const response = await login(k.account.address, '10:03:00');
    expect(response.status).toBe(503);
    expect(((await response.json()) as { code: string }).code).toBe('MAILBOX_UNAVAILABLE');
  });

  it('SPEC-1/AC-100 hub bị xóa trên Google: đăng nhập 10:02 mở phiên, lượt kiểm lỗi đặt dấu ngay, request sau đó 401 và hộp thư vận hành nhận cảnh báo hub', async () => {
    const { hubId, account } = await fixture();
    await check('10:00:00', hubId, 'auto', {});
    const response = await login(account.address, '10:02:00');
    expect(response.status).toBe(200);
    const cookie = cookieOf(response);
    expect(await request(cookie, '10:03:00')).toBe(200);

    await check('10:10:00', hubId, 'auto', { hubExists: false, impersonation: false, gmail: false });
    expect(await marked(hubId)).toEqual(T('10:10:00'));
    expect(await request(cookie, '10:11:00')).toBe(401);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0])).not.toContain(account.address);
  });

  it('SPEC-1/AC-101 lỗi liệt kê lịch và Drive không ảnh hưởng: hub không mang dấu, đăng nhập mở phiên', async () => {
    const { hubId, account } = await fixture();
    const outcome = await check('10:00:00', hubId, 'auto', { calendar: false, drive: false });
    expect(outcome).toMatchObject({ marked: false, cleared: false });
    expect(await marked(hubId)).toBeNull();
    expect((await login(account.address, '10:01:00')).status).toBe(200);
  });

  it('SPEC-1/AC-102 một lượt lỗi Gmail rồi lượt đạt: hub không mang dấu ở lúc nào, cả hai lần đăng nhập mở phiên', async () => {
    const { hubId, account } = await fixture();
    await check('10:00:00', hubId, 'auto', { gmail: false });
    expect(await streak(hubId)).toBe(1);
    expect(await marked(hubId)).toBeNull();
    expect((await login(account.address, '10:05:00')).status).toBe(200);
    await check('10:15:00', hubId, 'auto', {});
    expect(await streak(hubId)).toBe(0);
    expect(await marked(hubId)).toBeNull();
    expect((await login(account.address, '10:20:00')).status).toBe(200);
    expect(send).not.toHaveBeenCalled();
  });

  it('SPEC-1/AC-103 hai lượt liên tiếp lỗi Gmail: đăng nhập 10:05 mở phiên, sau lượt 10:15 hub mang dấu và đăng nhập 10:16 bị từ chối 503', async () => {
    const { hubId, account } = await fixture();
    await check('10:00:00', hubId, 'auto', { gmail: false });
    expect((await login(account.address, '10:05:00')).status).toBe(200);
    const outcome = await check('10:15:00', hubId, 'auto', { gmail: false });
    expect(outcome).toMatchObject({ marked: true });
    expect(await marked(hubId)).toEqual(T('10:15:00'));
    expect((await login(account.address, '10:16:00')).status).toBe(503);
  });

  it('SPEC-1/AC-106 hub mang dấu, mạo danh và Gmail đạt trở lại nhưng lịch và Drive còn lỗi: lượt kiểm tính là đạt, gỡ dấu, đăng nhập mở phiên', async () => {
    const { hubId, account } = await fixture({ unreachable_since: T('09:00:00') });
    await check('10:00:00', hubId, 'auto', { calendar: false, drive: false });
    expect(await marked(hubId)).toBeNull();
    expect((await login(account.address, '10:01:00')).status).toBe(200);
  });

  it('SPEC-1/AC-107 lượt tự động lúc 10:00 và lượt chạy tay lúc 10:05 đều lỗi Gmail (cùng đếm): hub mang dấu, đăng nhập 10:06 bị từ chối', async () => {
    const { hubId, account } = await fixture();
    await check('10:00:00', hubId, 'auto', { gmail: false });
    expect(await marked(hubId)).toBeNull();
    await check('10:05:00', hubId, 'manual', { gmail: false });
    expect(await marked(hubId)).toEqual(T('10:05:00'));
    expect((await login(account.address, '10:06:00')).status).toBe(503);
  });

  it('SPEC-1/AC-108 hub mang dấu, chỉ Drive còn lỗi, admin chạy tay: tính là đạt, gỡ dấu, đăng nhập mở phiên', async () => {
    const { hubId, account } = await fixture({ unreachable_since: T('09:00:00') });
    await check('10:00:00', hubId, 'manual', { drive: false });
    expect(await marked(hubId)).toBeNull();
    expect((await login(account.address, '10:01:00')).status).toBe(200);
  });

  it('SPEC-1/T-07 hub đã mang dấu giữ mốc đặt dấu đầu tiên khi lượt sau cũng lỗi; mạo danh lỗi đặt dấu ngay không chờ hai lượt', async () => {
    const { hubId } = await fixture();
    await check('10:00:00', hubId, 'auto', { impersonation: false });
    expect(await marked(hubId)).toEqual(T('10:00:00'));
    await check('10:15:00', hubId, 'auto', { impersonation: false });
    expect(await marked(hubId)).toEqual(T('10:00:00'));
    await check('10:30:00', hubId, 'auto', { gmail: false });
    expect(await marked(hubId)).toEqual(T('10:00:00'));
  });

  it('DSN-1/RZ-08 đặt dấu mở sự cố hub đúng một lần dù nhiều lượt lỗi; gỡ dấu đóng sự cố nên lần đặt dấu sau gửi thư bắt đầu mới', async () => {
    const { hubId } = await fixture();
    await check('10:00:00', hubId, 'auto', { impersonation: false });
    await check('10:15:00', hubId, 'auto', { impersonation: false });
    expect(send).toHaveBeenCalledTimes(1);
    await check('10:30:00', hubId, 'auto', {});
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE subject = $1 AND resolved_at IS NULL', [hubId])).rowCount).toBe(0);
    await check('10:45:00', hubId, 'auto', { impersonation: false });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('DSN-1/RZ-08 đặt dấu 10:00:00, gỡ 10:00:10, đặt lại 10:00:20 (trong 60 giây): sự cố cũ được đóng, đúng một sự cố mới mở và có hai thư bắt đầu', async () => {
    const { hubId } = await fixture();
    await check('10:00:00', hubId, 'auto', { impersonation: false });
    await check('10:00:10', hubId, 'manual', {});
    await check('10:00:20', hubId, 'manual', { impersonation: false });
    expect(send).toHaveBeenCalledTimes(2);
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE subject = $1 AND resolved_at IS NULL', [hubId])).rowCount).toBe(1);
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE subject = $1', [hubId])).rowCount).toBe(2);
  });

  it('DSN-1/RZ-08 đặt dấu rồi gỡ dấu liền không chờ cảnh báo xong: việc mở và đóng sự cố chạy đúng thứ tự, không sự cố nào còn mở', async () => {
    const { hubId } = await fixture();
    at('10:00:00');
    await service.applyCheck({ hubId, source: 'auto', ...OK, impersonation: false });
    await service.applyCheck({ hubId, source: 'manual', ...OK });
    await alerts.settled();
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE subject = $1 AND resolved_at IS NULL', [hubId])).rowCount).toBe(0);
  });

  it('SPEC-1/T-07 hai lượt lỗi Gmail đến cùng lúc được tuần tự hóa (khóa dòng hub): chuỗi đếm đủ 2 và hub mang dấu, không mất lần cập nhật', async () => {
    const { hubId } = await fixture();
    at('10:00:00');
    await Promise.all([service.applyCheck({ hubId, source: 'auto', ...OK, gmail: false }), service.applyCheck({ hubId, source: 'manual', ...OK, gmail: false })]);
    expect(await streak(hubId)).toBe(2);
    expect(await marked(hubId)).not.toBeNull();
  });

  it('DSN-1/DM-15 hub không có trong kho: không ném lỗi, kết quả missing', async () => {
    const outcome = await service.applyCheck({ hubId: '00000000-0000-4000-8000-000000000000', source: 'auto', ...OK });
    expect(outcome).toEqual({ kind: 'missing' });
  });
});

describe('dấu hub từ kết quả health check delegation (SPEC-2/R-16, DSN-1/RZ-37)', () => {
  let harness: Harness;
  let pool: Pool;
  let service: HubReachabilityService;
  let alerts: AlertIncidentService;
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();

  beforeAll(async () => {
    harness = await startHarness([HubReachabilityModule]);
    pool = harness.pool;
    service = harness.app.get(HubReachabilityService, { strict: false });
    alerts = harness.app.get(AlertIncidentService, { strict: false });
  }, 240_000);
  afterAll(async () => harness?.close());
  beforeEach(async () => {
    await pool.query('DELETE FROM alert_incident');
    send.mockReset().mockResolvedValue(true);
    (alerts as unknown as { sender: unknown }).sender = { send };
  });

  const HUB_SCOPE_LIST: GoogleScope[] = [GOOGLE_SCOPES.gmail_modify, GOOGLE_SCOPES.gmail_settings_sharing, GOOGLE_SCOPES.gmail_send, GOOGLE_SCOPES.calendar_readonly, GOOGLE_SCOPES.drive_readonly];
  // Kết quả của một lượt kiểm một hub: mọi scope đạt, trừ những scope nêu trong `failing` (kèm loại lỗi).
  const results = (hubId: string, failing: Partial<Record<GoogleScope, NonNullable<DelegationCheckResult['kind']>>> = {}): DelegationCheckResult[] =>
    HUB_SCOPE_LIST.map((scope) => {
      const kind = failing[scope];
      return { subject: `hub-${hubId}`, scope, hubId, ok: kind === undefined, explanation: kind === undefined ? null : 'lỗi', ...(kind === undefined ? {} : { kind }) };
    });
  const GMAIL_FAIL = { [GOOGLE_SCOPES.gmail_modify]: 'api_disabled' } as const;
  const run = async (hubId: string, source: 'auto' | 'manual', failing: Parameters<typeof results>[1] = {}) => {
    const outcome = await service.applyDelegationResults(source, results(hubId, failing));
    await alerts.settled();
    return outcome;
  };
  const marked = async (hubId: string) => (await pool.query<{ unreachable_since: Date | null }>('SELECT unreachable_since FROM hub WHERE id = $1', [hubId])).rows[0]!.unreachable_since;

  it('SPEC-2/AC-136 hub-1 có dấu, chạy tay mạo danh và Gmail đạt, scope Drive lỗi: dấu được gỡ', async () => {
    const hubId = await seedHub(pool, { unreachable_since: T('09:00:00') });
    await run(hubId, 'manual', { [GOOGLE_SCOPES.drive_readonly]: 'missing_scope' });
    expect(await marked(hubId)).toBeNull();
  });

  it('SPEC-2/AC-137 hub-1 chưa có dấu, mạo danh hub-1 thất bại (delegation bị thu hồi): đặt dấu ngay ở lượt chạy tay này, vận hành nhận cảnh báo', async () => {
    const hubId = await seedHub(pool);
    const failing = Object.fromEntries(HUB_SCOPE_LIST.map((scope) => [scope, 'delegation_unauthorized'])) as Parameters<typeof results>[1];
    await run(hubId, 'manual', failing);
    expect(await marked(hubId)).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('SPEC-2/AC-146 hub-1 chưa có dấu, chạy tay chỉ scope Drive và Calendar lỗi: không đặt dấu', async () => {
    const hubId = await seedHub(pool);
    const outcome = await run(hubId, 'manual', { [GOOGLE_SCOPES.drive_readonly]: 'missing_scope', [GOOGLE_SCOPES.calendar_readonly]: 'api_disabled' });
    expect(outcome).toEqual([{ kind: 'applied', marked: false, cleared: false }]);
    expect(await marked(hubId)).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('SPEC-2/AC-147 lượt tự động 02:00 lỗi Gmail: chưa có dấu; chạy tay ngay sau đó lỗi Gmail: đặt dấu vì 2 lượt liên tiếp', async () => {
    const hubId = await seedHub(pool);
    await run(hubId, 'auto', GMAIL_FAIL);
    expect(await marked(hubId)).toBeNull();
    await run(hubId, 'manual', GMAIL_FAIL);
    expect(await marked(hubId)).not.toBeNull();
  });

  it('SPEC-2/AC-148 chạy tay lỗi Gmail, lượt tự động đạt, lượt sau lỗi Gmail: không đặt dấu ở lượt nào', async () => {
    const hubId = await seedHub(pool);
    await run(hubId, 'manual', GMAIL_FAIL);
    expect(await marked(hubId)).toBeNull();
    await run(hubId, 'auto');
    expect(await marked(hubId)).toBeNull();
    await run(hubId, 'auto', GMAIL_FAIL);
    expect(await marked(hubId)).toBeNull();
  });

  it('SPEC-2/AC-137 hub không tồn tại trên Google (user thiếu hoặc bị khóa): đặt dấu ngay; kết quả của subject không thuộc hub bị bỏ qua', async () => {
    const hubId = await seedHub(pool);
    const failing = Object.fromEntries(HUB_SCOPE_LIST.map((scope) => [scope, 'user_missing_or_suspended'])) as Parameters<typeof results>[1];
    const environment: DelegationCheckResult = { subject: 'directory_admin', scope: GOOGLE_SCOPES.directory_user, ok: false, explanation: 'lỗi', kind: 'missing_scope' };
    const outcome = await service.applyDelegationResults('auto', [...results(hubId, failing), environment]);
    expect(outcome).toHaveLength(1);
    expect(await marked(hubId)).not.toBeNull();
  });
});
