import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Controller, Get, Module, Param } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GoogleUnavailableError } from '../../src/google/google-errors';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import type { ImpersonationGate } from '../../src/google/impersonation-gate';
import { GoogleTokenError, type TokenProvider } from '../../src/google/token-provider';
import { Public } from '../../src/common/guards/session.guard';
import { seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

// Route thử thay cho Inbox thật (PLAN-5 mục 8): xin token qua GoogleAuthService thật (cổng và bộ lấy token giả), rồi "đọc Gmail".
const tokenFaults = new Map<string, Error>();
const gmailFaults = new Map<string, Error>();
const gate = { assertAllowed: async () => undefined } as unknown as ImpersonationGate;
const tokens = {
  getToken: async ({ subject }: { subject: string }) => {
    const fault = tokenFaults.get(subject);
    if (fault) throw fault;
    return 'tok';
  },
} as unknown as TokenProvider;
const googleAuth = new GoogleAuthService(gate, tokens);

@Controller('test-hub')
class TestInboxController {
  @Public()
  @Get(':hubId/inbox')
  async inbox(@Param('hubId') hubId: string) {
    await googleAuth.getAccessToken({ flow: GOOGLE_FLOW.hub, mailbox: hubId, scope: 'https://www.googleapis.com/auth/gmail.readonly', hubId });
    const fault = gmailFaults.get(hubId);
    if (fault) throw fault;
    return { messages: [] };
  }
}
@Module({ controllers: [TestInboxController] })
class TestInboxModule {}

const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);
const HUB_MESSAGE = 'Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: ';
const revoked = () => new GoogleTokenError('token_request_failed', 'token_exchange', 400, 'invalid_grant');

describe('lỗi mức hub trên đường request (SPEC-4/R-11, DSN-1/RZ-87)', () => {
  let harness: Harness;
  let pool: Pool;
  let service: AlertIncidentService;
  let stdout: MockInstance;
  let logs: string[];
  const sentAt: Date[] = [];
  const send = vi.fn<(content: { subject: string; text: string }) => Promise<boolean>>();

  beforeAll(async () => {
    harness = await startHarness([TestInboxModule]);
    pool = harness.pool;
    service = harness.app.get(AlertIncidentService, { strict: false });
    (service as unknown as { sender: unknown }).sender = { send };
  }, 240_000);
  afterAll(async () => harness?.close());

  beforeEach(async () => {
    await pool.query('DELETE FROM alert_incident');
    tokenFaults.clear();
    gmailFaults.clear();
    sentAt.length = 0;
    send.mockReset().mockImplementation(async () => {
      sentAt.push(new Date());
      return true;
    });
    logs = [];
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      logs.push(String(chunk));
      return true;
    });
  });
  afterEach(() => {
    stdout.mockRestore();
    vi.useRealTimers();
  });

  const hub = async (label: string) => {
    const address = testAddress(`${label}-${randomUUID().slice(0, 8)}`);
    return { id: await seedHub(pool, { address }), address };
  };
  const openInbox = async (hubId: string) => {
    const response = await fetch(`${harness.baseUrl}/test-hub/${hubId}/inbox`);
    return { status: response.status, body: (await response.json()) as { message?: string; referenceId?: string } };
  };
  const incidents = async (hubId: string) =>
    (await pool.query<{ check_name: string; started_at: Date }>("SELECT check_name, started_at FROM alert_incident WHERE subject_kind = 'hub' AND subject = $1", [hubId])).rows;

  it('SPEC-4/AC-75 delegation H2 thu hồi 10:00:00, alias mở Inbox 10:00:30: thư nêu H2 tới trước 10:05:00, started_at là request đầu tiên', async () => {
    const h2 = await hub('h2');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T('10:00:00'));
    tokenFaults.set(h2.id, revoked());
    vi.setSystemTime(T('10:00:30'));
    const first = await openInbox(h2.id);
    vi.setSystemTime(T('10:01:00'));
    const second = await openInbox(h2.id);
    await service.settled();
    expect(first.status).toBe(503);
    expect(second.status).toBe(503);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0])).toContain(h2.address);
    expect(sentAt[0]!.getTime()).toBeLessThan(T('10:05:00').getTime());
    expect(await incidents(h2.id)).toEqual([{ check_name: 'impersonation', started_at: T('10:00:30') }]);
  });

  it('SPEC-4/AC-33 kênh gửi cảnh báo lỗi: alias trên H2 vẫn nhận 503 với thông báo, không 500, lỗi gửi có trong log', async () => {
    const h2 = await hub('h2');
    tokenFaults.set(h2.id, revoked());
    send.mockRejectedValue(new Error('ses down'));
    const result = await openInbox(h2.id);
    await service.settled();
    expect(result.status).toBe(503);
    expect(result.body.message).toBe(`${HUB_MESSAGE}${result.body.referenceId}`);
    expect(send).toHaveBeenCalledTimes(1);
    expect(logs.some((line) => /Không xử lý được cảnh báo sự cố/.test(line))).toBe(true);
  });

  it('SPEC-4/AC-102 hub H2 đang sự cố: alias thấy thông báo kèm reference ID khớp đúng một dòng log', async () => {
    const h2 = await hub('h2');
    tokenFaults.set(h2.id, revoked());
    const result = await openInbox(h2.id);
    await service.settled();
    const referenceId = result.body.referenceId!;
    expect(result.body.message).toBe(`${HUB_MESSAGE}${referenceId}`);
    expect(logs.filter((line) => line.includes(referenceId))).toHaveLength(1);
  });

  it('SPEC-4/AC-32 hub H2 hỏng, alias trên H1 mở Inbox không lỗi', async () => {
    const h1 = await hub('h1');
    const h2 = await hub('h2');
    tokenFaults.set(h2.id, revoked());
    expect((await openInbox(h2.id)).status).toBe(503);
    const result = await openInbox(h1.id);
    await service.settled();
    expect(result).toEqual({ status: 200, body: { messages: [] } });
    expect(await incidents(h1.id)).toEqual([]);
  });

  it('DSN-1/RZ-87 Gmail 503 đơn lẻ rồi một lỗi mạng: lỗi Google đã dịch của request, không thông báo SPEC-4/R-11, không sự cố, không thư', async () => {
    const h1 = await hub('hub1');
    for (const fault of [new GoogleUnavailableError({ status: 503, reason: 'backendError' }), new GoogleUnavailableError({ status: 0, reason: 'network_error' })]) {
      gmailFaults.set(h1.id, fault);
      const result = await openInbox(h1.id);
      expect(result.status).toBe(503);
      expect(result.body.message).not.toContain('Hộp thư tạm thời không truy cập được');
    }
    await service.settled();
    expect(await incidents(h1.id)).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    const flags = (await pool.query('SELECT unreachable_since, gmail_fail_streak FROM hub WHERE id = $1', [h1.id])).rows[0];
    expect(flags).toEqual({ unreachable_since: null, gmail_fail_streak: 0 });
  });
});
