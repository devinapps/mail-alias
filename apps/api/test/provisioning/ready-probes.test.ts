import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { READ_BACK_LIMIT_MS, type ReadBackClock } from '../../src/google/read-back';
import { ProvisioningStepRepository } from '../../src/provisioning/provisioning-step.repository';
import { ReadyService } from '../../src/provisioning/ready.service';
import { ProbeInboundStep } from '../../src/provisioning/steps/probe-inbound.step';
import { ProbeOutboundStep } from '../../src/provisioning/steps/probe-outbound.step';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { FakeClock } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-14, SPEC-2/R-07, DSN-1/RZ-28: hai thư thử ready. Postgres thật, Gmail giả (HTTP thật); mạng giao thư do test mô phỏng
// mỗi lần đồng hồ giả lập chờ (sleep): thư gửi tới alias thì vào hộp thư hub, thư hub gửi tới hộp thư kiểm tra thì vào hộp thư đó.
const HUB = testAddress('hub1');
const PROBE = testAddress('probe');
const ALIAS = testAddress('lan');

const headerValue = (raw: string, name: string): string | undefined => new RegExp(`^${name}:\\s*(.*)$`, 'im').exec(raw)?.[1]?.trim();

describe('hai thư thử ready (PLAN-3/TK-14)', () => {
  const fake = new FakeGmail();
  const clock = new FakeClock();
  const requests: { flow: string; mailbox: string }[] = [];
  let harness: Harness;
  let pool: Pool;
  let service: ReadyService;
  let hub: FakeMailbox;
  let probe: FakeMailbox;
  let accountId: string;
  // Giả lập mạng: thư tới alias có đến hub hay không.
  let inboundArrives = true;
  // Số thư thử tới alias bị mất trước khi địa chỉ nhận thư (Google chưa giao tới group vừa tạo, thư bị trả về).
  let inboundLost = 0;
  const routed = new Set<string>();

  // Mỗi lần chờ: giao các thư vừa gửi. Hub gửi mà alias chưa là send-as thì Gmail đổi From thành địa chỉ hub (SPEC-2/AC-19).
  const deliverPending = (): void => {
    for (const message of probe.sent) {
      if (routed.has(`probe:${message.id}`) || !inboundArrives) continue;
      routed.add(`probe:${message.id}`);
      if (inboundLost > 0) {
        inboundLost -= 1;
        continue;
      }
      hub.deliver({ raw: message.raw });
    }
    for (const message of hub.sent) {
      if (routed.has(`hub:${message.id}`)) continue;
      routed.add(`hub:${message.id}`);
      const from = headerValue(message.raw, 'From')!;
      const hasSendAs = hub.sendAs().some((entry) => entry.sendAsEmail === from);
      probe.deliver({ raw: hasSendAs ? message.raw : message.raw.replace(/^From:.*$/im, `From: ${HUB}`) });
    }
  };
  const timer: ReadBackClock = {
    now: clock.now,
    sleep: async (ms) => {
      clock.advance(ms);
      deliverPending();
    },
  };

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    const gmail = new GmailMailClient(
      {
        getAccessToken: async (request) => {
          requests.push({ flow: request.flow, mailbox: request.mailbox });
          return `token-${request.mailbox}`;
        },
      },
      { baseUrl: fake.baseUrl },
    );
    const steps = new ProvisioningStepRepository(pool);
    service = new ReadyService(pool, steps, new ProbeInboundStep(gmail, PROBE), new ProbeOutboundStep(gmail, PROBE));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    requests.length = 0;
    routed.clear();
    inboundArrives = true;
    inboundLost = 0;
    hub = fake.addMailbox(HUB, { token: `token-${HUB}` });
    probe = fake.addMailbox(PROBE, { token: `token-${PROBE}` });
    hub.setSendAs([{ sendAsEmail: ALIAS, verificationStatus: 'accepted' }]);
    for (const table of ['provisioning_step', 'slot_reservation', 'login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    accountId = await seed();
  });

  const seed = async (fields: Record<string, unknown> = {}): Promise<string> =>
    (await seedAccount(pool, { address: ALIAS, state: 'setup_incomplete', hubId: await seedHub(pool, { address: HUB }), ...fields })).account.id;
  const input = () => ({ accountId, flow: GOOGLE_FLOW.hub, address: ALIAS, hubAddress: HUB, clock: timer });
  const stateOf = async (): Promise<string> => (await pool.query<{ state: string }>('SELECT state FROM account WHERE id = $1', [accountId])).rows[0]!.state;
  const stepRows = async () => (await pool.query<{ step: string; status: string }>('SELECT step, status FROM provisioning_step WHERE account_id = $1 ORDER BY step', [accountId])).rows;

  it('SPEC-2/AC-65: probe@ là hộp thư kiểm tra, alias lan đã có send-as thì thư thử đọc ở probe với From là lan, mạo danh probe theo luồng probe, alias thành enabled', async () => {
    const result = await service.check(input());

    expect(result).toMatchObject({ ready: true, state: 'enabled' });
    expect(await stateOf()).toBe('enabled');
    expect((await stepRows()).map((row) => [row.step, row.status])).toEqual([['probe_inbound', 'done'], ['probe_outbound', 'done']]);
    // Thư thử tới hộp thư kiểm tra có From là alias (không phải hub).
    expect(probe.messages().filter((message) => message.labelIds.includes('INBOX')).map((message) => headerValue(message.raw, 'From'))).toEqual([ALIAS]);
    // Mạo danh hộp thư kiểm tra chỉ trong luồng probe; hub chỉ trong luồng hub.
    expect(requests).toContainEqual({ flow: GOOGLE_FLOW.probe, mailbox: PROBE });
    expect(requests.filter((request) => request.mailbox === PROBE).every((request) => request.flow === GOOGLE_FLOW.probe)).toBe(true);
    expect(requests.filter((request) => request.mailbox === HUB).every((request) => request.flow === GOOGLE_FLOW.hub)).toBe(true);
  });

  it('SPEC-2/AC-12: Gmail đặt Message-ID riêng cho thư gửi qua API (như Gmail thật) thì hai thư thử vẫn được nhận ra và alias thành enabled', async () => {
    hub.rewriteMessageIdOnSend = true;
    probe.rewriteMessageIdOnSend = true;
    const start = clock.now();

    const result = await service.check(input());

    expect(result).toMatchObject({ ready: true, state: 'enabled' });
    expect(await stateOf()).toBe('enabled');
    expect((await stepRows()).map((row) => [row.step, row.status])).toEqual([['probe_inbound', 'done'], ['probe_outbound', 'done']]);
    expect(clock.now() - start).toBeLessThan(READ_BACK_LIMIT_MS);
  });

  it('SPEC-2/AC-12: thư thử đầu tiên tới alias bị mất (địa chỉ vừa tạo chưa nhận thư) thì thư thử được gửi lại trong 10 phút và alias thành enabled', async () => {
    hub.rewriteMessageIdOnSend = true;
    probe.rewriteMessageIdOnSend = true;
    inboundLost = 1;
    const start = clock.now();

    const result = await service.check(input());

    expect(result).toMatchObject({ ready: true, state: 'enabled' });
    expect((await stepRows()).map((row) => [row.step, row.status])).toEqual([['probe_inbound', 'done'], ['probe_outbound', 'done']]);
    expect(probe.sent.length).toBeGreaterThan(1);
    expect(clock.now() - start).toBeLessThan(READ_BACK_LIMIT_MS);
  });

  it('SPEC-2/AC-19: thư thử từ alias tới nơi với From là địa chỉ hub thì alias không ready, vẫn setup incomplete, bước probe_outbound được nêu tên', async () => {
    hub.setSendAs([]);

    const result = await service.check(input());

    expect(result).toMatchObject({ ready: false, state: 'setup_incomplete', failedStep: 'probe_outbound' });
    expect(await stateOf()).toBe('setup_incomplete');
    expect((await stepRows()).map((row) => [row.step, row.status])).toEqual([['probe_inbound', 'done'], ['probe_outbound', 'failed']]);
    expect(result.failure?.message).toContain('probe_outbound');
    // Cổng Auth và Mail chặn theo state <> enabled: state vẫn setup_incomplete nên cả đăng nhập lẫn gửi mail đều bị chặn.
  });

  it('SPEC-2/AC-78: thư thử tới alias chưa tới hub sau 10 phút thì alias ở setup incomplete và bước probe_inbound được nêu tên là lỗi', async () => {
    inboundArrives = false;
    const start = clock.now();

    const result = await service.check(input());

    expect(result).toMatchObject({ ready: false, state: 'setup_incomplete', failedStep: 'probe_inbound' });
    expect(result.failure).toMatchObject({ kind: 'timeout' });
    expect(result.failure?.message).toContain('probe_inbound');
    expect(clock.now() - start).toBe(READ_BACK_LIMIT_MS);
    expect(await stateOf()).toBe('setup_incomplete');
    // Dừng ở bước lỗi đầu tiên: thư thử từ alias chưa được gửi.
    expect(hub.sent).toHaveLength(0);
    expect((await stepRows()).map((row) => [row.step, row.status])).toEqual([['probe_inbound', 'failed']]);
  });

  it('DSN-1/RZ-28: chỉ khi cả hai done mới đổi trạng thái; SPEC-2/X-17 migrated_disabled và X-21 disabled_before_move đều sang disabled', async () => {
    await pool.query('UPDATE account SET migrated_disabled = true WHERE id = $1', [accountId]);
    expect(await service.check(input())).toMatchObject({ ready: true, state: 'disabled' });
    expect(await stateOf()).toBe('disabled');

    await pool.query("UPDATE account SET state = 'setup_incomplete', migrated_disabled = false, disabled_before_move = true WHERE id = $1", [accountId]);
    expect(await service.check(input())).toMatchObject({ ready: true, state: 'disabled' });
    expect(await stateOf()).toBe('disabled');
  });
});
