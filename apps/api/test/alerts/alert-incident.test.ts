import 'reflect-metadata';
import { Pool } from 'pg';
import { parseConfig } from '../../src/common/config/config.loader';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import { startHarness, type Harness } from '../support/app-harness';
import { seedAccount, seedHub } from '../support/accounts';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { BASE_CONFIG } from '../support/base-config';
import { IncidentReminderJob } from '../../src/alerts/incident-reminder.job';

const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

describe('sự cố cảnh báo theo hub và theo alias (DSN-1/DM-46, DSN-1/RZ-08, SPEC-1/R-08)', () => {
  let harness: Harness;
  let pool: Pool;
  let service: AlertIncidentService;
  let clock: { now(): Date };
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    service = harness.app.get(AlertIncidentService, { strict: false });
    clock = harness.app.get(SESSION_CLOCK, { strict: false });
    (service as unknown as { sender: unknown }).sender = { send };
  }, 240_000);
  afterAll(async () => harness?.close());

  const original = { now: undefined as undefined | (() => Date) };
  beforeEach(async () => {
    original.now = clock.now;
    await pool.query('DELETE FROM alert_incident');
    send.mockReset().mockResolvedValue(true);
  });
  afterEach(() => {
    clock.now = original.now!;
  });
  const at = (time: string) => {
    const when = T(time);
    clock.now = () => when;
  };
  const alias = async (fields = {}) => (await seedAccount(pool, { hubId: null, ...fields })).account;
  const alertAccount = async (time: string, account: { id: string; address: string }) => {
    at(time);
    service.notifyNoHub(account);
    await service.settled();
  };

  it('SPEC-1/AC-78 alias chưa có hub đăng nhập lúc 10:00, 10:20 và 10:40: đúng một thư nêu tên alias', async () => {
    const account = await alias();
    for (const time of ['10:00:00', '10:20:00', '10:40:00']) await alertAccount(time, account);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0])).toContain(account.address);
  });

  it('SPEC-1/AC-109 tối đa một thư mỗi giờ cho alias, neo vào lần gửi trước: 10:00 tới 10:40 một thư, 11:05 một thư nữa, 11:30 không', async () => {
    const account = await alias();
    for (const time of ['10:00:00', '10:20:00', '10:40:00', '11:05:00', '11:30:00']) await alertAccount(time, account);
    expect(send).toHaveBeenCalledTimes(2);
    const other = await alias();
    await alertAccount('11:31:00', other);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('SPEC-1/AC-94 sự cố hub chỉ mở một lần cho mỗi hub: sáu lần gọi (hai alias, ba lần) đúng một thư nêu tên hub, không nêu tên alias', async () => {
    const hubId = await seedHub(pool, { unreachable_since: T('09:55:00') });
    const hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    const x = await alias({ hubId });
    const y = await alias({ hubId });
    for (const time of ['10:00:00', '10:20:00', '10:40:00']) {
      at(time);
      service.notifyHubUnreachable(hubId);
      service.notifyHubUnreachable(hubId);
      await service.settled();
    }
    expect(send).toHaveBeenCalledTimes(1);
    const text = JSON.stringify(send.mock.calls[0]);
    expect(text).toContain(hubAddress);
    expect(text).not.toContain(x.address);
    expect(text).not.toContain(y.address);
  });

  it('DSN-1/RZ-08 một cookie còn sống bơm 200 request trong một phút chỉ tạo đúng một lượt xử lý (không hai truy vấn ghi cho mỗi request)', async () => {
    const account = await alias();
    const spy = vi.spyOn(pool, 'query');
    at('10:00:00');
    for (let i = 0; i < 200; i += 1) service.notifyNoHub(account);
    await service.settled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls.filter(([text]) => /alert_incident/.test(String(text))).length).toBeLessThanOrEqual(2);
    spy.mockRestore();
  });

  it('SPEC-1/AC-13 gửi lỗi vẫn ghi nhận lần gửi đã thử (last_notified_at) và không ném lỗi', async () => {
    send.mockResolvedValue(false);
    const account = await alias();
    await alertAccount('10:00:00', account);
    await alertAccount('10:10:00', account);
    expect(send).toHaveBeenCalledTimes(1);
    const rows = (await pool.query<{ last_notified_at: Date }>("SELECT last_notified_at FROM alert_incident WHERE subject = $1", [account.id])).rows;
    expect(rows).toEqual([{ last_notified_at: T('10:00:00') }]);
  });

  it('DSN-1/DM-46 năm lần gọi song song cho cùng alias chỉ gửi một thư và chỉ có một sự cố mở', async () => {
    const account = await alias();
    at('10:00:00');
    for (let i = 0; i < 5; i += 1) service.notifyNoHub(account);
    await service.settled();
    expect(send).toHaveBeenCalledTimes(1);
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE subject = $1 AND resolved_at IS NULL', [account.id])).rowCount).toBe(1);
  });

  it('DSN-1/DM-46 sự cố đã resolved không chặn sự cố mới cùng khóa', async () => {
    const account = await alias();
    await alertAccount('10:00:00', account);
    await pool.query("UPDATE alert_incident SET resolved_at = now() WHERE subject = $1", [account.id]);
    await alertAccount('10:05:00', account);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('SPEC-1/R-08 chưa gắn bộ gửi (AlertSender) thì không ném lỗi và vẫn ghi sự cố', async () => {
    (service as unknown as { sender: unknown }).sender = undefined;
    const account = await alias();
    await alertAccount('10:00:00', account);
    (service as unknown as { sender: unknown }).sender = { send };
    expect((await pool.query('SELECT 1 FROM alert_incident WHERE subject = $1', [account.id])).rowCount).toBe(1);
  });

  it('SPEC-4/AC-101 hub H2 sự cố 10:00:00 tới 12:30:00, 500 request và 10 lượt kiểm báo lỗi: đúng 4 thư (bắt đầu trước 10:05:00, nhắc 11:00:00 và 12:00:00, hết 12:30:00)', async () => {
    const hubId = await seedHub(pool);
    const key = { kind: 'hub' as const, subject: hubId, check: 'impersonation' };
    const job = harness.app.get(IncidentReminderJob, { strict: false });
    const sentAt: Date[] = [];
    send.mockImplementation(async () => {
      sentAt.push(clock.now());
      return true;
    });
    let requests = 0;
    let checks = 0;
    for (let minute = 0; minute <= 150; minute += 1) {
      const now = new Date(T('10:00:00').getTime() + minute * 60_000);
      clock.now = () => now;
      if (minute < 150) {
        for (let i = 0; i < (minute < 50 ? 4 : 3) && requests < 500; i += 1, requests += 1) service.openIncident(key, now);
        if (minute % 15 === 0 && checks < 10) {
          service.openIncident(key, now);
          checks += 1;
        }
      } else {
        service.resolveIncident(key);
      }
      await service.settled();
      await job.run({ job: job.name, scheduledFor: now, logger: undefined as never });
    }
    expect(requests).toBe(500);
    expect(checks).toBe(10);
    expect(send).toHaveBeenCalledTimes(4);
    expect(sentAt[0]!.getTime()).toBeLessThanOrEqual(T('10:05:00').getTime());
    expect(sentAt.slice(1)).toEqual([T('11:00:00'), T('12:00:00'), T('12:30:00')]);
    expect(send.mock.calls.map(([content]) => content.subject)).toEqual([
      expect.stringContaining('bắt đầu'),
      expect.stringContaining('nhắc lại'),
      expect.stringContaining('nhắc lại'),
      expect.stringContaining('đã hết'),
    ]);
  });

  it('DSN-1/RZ-87 sự cố hết đúng mốc nhắc 11:00:00 chỉ nhận thư hết; worker dừng lâu không dồn thư nhắc', async () => {
    const job = harness.app.get(IncidentReminderJob, { strict: false });
    const tick = async (time: string) => {
      at(time);
      await job.run({ job: job.name, scheduledFor: T(time), logger: undefined as never });
    };
    const a = { kind: 'hub' as const, subject: await seedHub(pool), check: 'gmail' };
    at('10:00:00');
    service.openIncident(a, T('10:00:00'));
    await service.settled();
    at('11:00:00');
    service.resolveIncident(a);
    await service.settled();
    await tick('11:00:00');
    expect(send.mock.calls.map(([content]) => content.subject)).toEqual([expect.stringContaining('bắt đầu'), expect.stringContaining('đã hết')]);

    send.mockClear();
    const b = { kind: 'hub' as const, subject: await seedHub(pool), check: 'gmail' };
    at('10:00:00');
    service.openIncident(b, T('10:00:00'));
    await service.settled();
    await tick('13:30:00');
    await tick('13:31:00');
    await tick('13:59:00');
    await tick('14:00:00');
    expect(send).toHaveBeenCalledTimes(3);
    expect((await pool.query('SELECT reminders_sent FROM alert_incident WHERE subject = $1', [b.subject])).rows).toEqual([{ reminders_sent: 4 }]);
  });

  it('DSN-1/CMP-10 khóa alerts.from_address và alerts.ses_region đọc được, tùy chọn, và địa chỉ gửi phải là email', () => {
    const base = BASE_CONFIG;
    expect(parseConfig(base).alerts).toEqual({});
    expect(parseConfig(`${base}alerts:\n  from_address: alerts@example.test\n  ses_region: ap-southeast-1\n`).alerts).toEqual({ from_address: 'alerts@example.test', ses_region: 'ap-southeast-1' });
    expect(() => parseConfig(`${base}alerts:\n  from_address: khong-phai-email\n`)).toThrow(/from_address/);
  });
});
