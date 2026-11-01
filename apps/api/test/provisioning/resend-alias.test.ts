import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { PG_POOL } from '../../src/db/db.module';
import { AddressLock } from '../../src/provisioning/address-lock';
import { AliasResendService } from '../../src/provisioning/alias-resend.service';
import { READ_BACK_CLOCK } from '../../src/provisioning/cleanup/resource-remover';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { ProvisioningStepRepository } from '../../src/provisioning/provisioning-step.repository';
import { ReadyService } from '../../src/provisioning/ready.service';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { StepExecutor } from '../../src/provisioning/step-executor';
import { CalendarStep } from '../../src/provisioning/steps/calendar.step';
import { DriveFolderStep } from '../../src/provisioning/steps/drive-folder.step';
import { GroupStep } from '../../src/provisioning/steps/group.step';
import { ProbeInboundStep } from '../../src/provisioning/steps/probe-inbound.step';
import { ProbeOutboundStep } from '../../src/provisioning/steps/probe-outbound.step';
import { SendAsStep } from '../../src/provisioning/steps/send-as.step';
import { InMemoryWorkspacePreparer, WORKSPACE_PREPARER } from '../../src/provisioning/workspace-preparer.port';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-16, DSN-1/API-33, SPEC-2/R-04: gửi lại cấp phát trên AppModule thật + Postgres thật; Google và Gmail giả (HTTP thật), mọi chờ đợi qua đồng hồ giả lập.
const PASSWORD = 'Aa1!aaaa';
const HUB = testAddress('hub1');
const HUB2 = testAddress('hub2');
const PROBE = BASE_CONFIG_VALUES.probeMailbox;
const LAN = testAddress('lan');

const google = new FakeGoogle();
const gmail = new FakeGmail();
const preparer = new InMemoryWorkspacePreparer();
const clock = new FakeClock();
let hubBox: FakeMailbox;
let probeBox: FakeMailbox;
const routed = new Set<string>();
const deliverPending = (): void => {
  for (const message of probeBox.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    hubBox.deliver({ raw: message.raw });
  }
  for (const message of hubBox.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    probeBox.deliver({ raw: message.raw });
  }
};
const timer: ReadBackClock = {
  now: clock.now,
  sleep: async (ms) => {
    clock.advance(ms);
    deliverPending();
  },
};
const tokens = { getAccessToken: async (request: { mailbox: string }): Promise<string> => `token-${request.mailbox}` };

// AccountsModule chưa dựng AliasResendService (accounts.module.ts nằm ngoài Files của TK-16, TK-53 nối); test cấp bản dựng từ chính các lớp thật.
@Global()
@Module({
  providers: [
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: gmail.baseUrl }) },
    { provide: WORKSPACE_PREPARER, useValue: preparer },
    { provide: READ_BACK_CLOCK, useValue: timer },
    {
      provide: AliasResendService,
      inject: [PG_POOL, DirectoryClient, GmailMailClient, GmailSendAsClient],
      useFactory: (pool: Pool, directory: DirectoryClient, mail: GmailMailClient, sendAs: GmailSendAsClient) => {
        const conflicts = new DirectoryConflictChecker(directory);
        const stepRepository = new ProvisioningStepRepository(pool);
        const hubs = new HubRepository(pool);
        return new AliasResendService({
          pool,
          addressLock: new AddressLock(pool),
          conflicts,
          slots: new SlotReservationService(pool, hubs, new HubLoadReader(directory)),
          hubs,
          stepRepository,
          executor: new StepExecutor(stepRepository, [new GroupStep(directory, conflicts), new SendAsStep(sendAs), new CalendarStep(preparer), new DriveFolderStep(preparer)]),
          ready: new ReadyService(pool, stepRepository, new ProbeInboundStep(mail, PROBE), new ProbeOutboundStep(mail, PROBE)),
          clock: timer,
        });
      },
    },
  ],
  exports: [DirectoryClient, GmailSendAsClient, GmailMailClient, WORKSPACE_PREPARER, READ_BACK_CLOCK, AliasResendService],
})
class GoogleTestModule {}

describe('gửi lại cấp phát (PLAN-3/TK-16)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let hub2Id: string;
  let cookie: string;

  beforeAll(async () => {
    await google.start();
    await gmail.start();
    harness = await startHarness([GoogleTestModule]);
    pool = harness.pool;
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: admin.address, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await google.stop();
    await gmail.stop();
  });
  beforeEach(async () => {
    google.reset();
    gmail.reset();
    routed.clear();
    preparer.calls.length = 0;
    google.addUser(HUB);
    google.addMailbox(HUB);
    google.addUser(HUB2);
    hubBox = gmail.addMailbox(HUB, { token: `token-${HUB}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    for (const table of ['provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool, { address: HUB, capacity: 30 });
    hub2Id = await seedHub(pool, { address: HUB2, capacity: 30 });
  });

  // Alias ở setup incomplete trên hub-1 cùng chỗ giữ `create` của nó (tình trạng sau một lần tạo dừng giữa chừng hoặc sau chuyển lỗi).
  const seedIncomplete = async (fields: Record<string, unknown> = {}): Promise<string> => {
    const { account } = await seedAccount(pool, { address: LAN, state: 'setup_incomplete', hubId });
    for (const [column, value] of Object.entries(fields)) await pool.query(`UPDATE account SET ${column} = $1 WHERE id = $2`, [value, account.id]);
    await pool.query("INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'create')", [hubId, account.id]);
    return account.id;
  };
  const retry = (id: string, body?: Record<string, unknown>) =>
    fetch(`${harness.baseUrl}/api/admin/aliases/${id}/retry`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body ?? {}) });
  const accountRow = async (id: string) => (await pool.query<{ state: string; hub_id: string; disabled_before_move: boolean }>('SELECT state, hub_id, disabled_before_move FROM account WHERE id = $1', [id])).rows[0]!;

  type RetryBody = { state: string; steps: { step: string; status: string }[] };

  it('SPEC-2/AC-13 group của chính alias trên hub-1 đã có, bước send-as dừng trước đó: gửi lại không bị directory từ chối, chỉ send-as chạy, không group thứ hai', async () => {
    const id = await seedIncomplete();
    google.addGroup(LAN, { members: [HUB] });
    await pool.query("INSERT INTO provisioning_step (account_id, step, status, first_call_at, finished_at) VALUES ($1, 'group', 'done', now(), now())", [id]);
    await pool.query("INSERT INTO provisioning_step (account_id, step, status, first_call_at, error_text) VALUES ($1, 'send_as', 'failed', now(), 'lỗi')", [id]);

    const response = await retry(id);

    expect(response.status).toBe(202);
    const body = (await response.json()) as RetryBody;
    expect(body.steps.map((item) => [item.step, item.status])).toEqual([
      ['group', 'done'],
      ['send_as', 'done'],
      ['calendar', 'done'],
      ['drive_folder', 'done'],
      ['probe_inbound', 'done'],
      ['probe_outbound', 'done'],
    ]);
    expect(google.callCount('groups.insert')).toBe(0);
    expect(google.callCount('sendAs.create')).toBe(1);
    // PLAN-3/TK-54: lịch và thư mục đi qua preparer của test, không phải bản hoãn của production.
    expect(preparer.calls).toEqual([['calendar', LAN], ['drive_folder', LAN]]);
    expect(google.membersOf(LAN)).toEqual([HUB]);
    expect((await accountRow(id)).state).toBe('enabled');
    expect((await pool.query('SELECT 1 FROM slot_reservation WHERE account_id = $1', [id])).rowCount).toBe(0);
  });

  it('SPEC-2/AC-13 send-as vẫn lỗi thì tài khoản ở setup incomplete tới khi đạt, chỗ giữ còn và hai thư thử chưa chạy', async () => {
    const id = await seedIncomplete();
    google.addGroup(LAN, { members: [HUB] });
    await pool.query("INSERT INTO provisioning_step (account_id, step, status, first_call_at, finished_at) VALUES ($1, 'group', 'done', now(), now())", [id]);
    google.failNext('sendAs.create', { status: 500, reason: 'backendError' });

    const body = (await (await retry(id)).json()) as RetryBody;

    expect(body.state).toBe('setup_incomplete');
    expect(body.steps.find((item) => item.step === 'send_as')?.status).toBe('failed');
    expect(body.steps.some((item) => item.step.startsWith('probe'))).toBe(false);
    expect((await accountRow(id)).state).toBe('setup_incomplete');
    expect((await pool.query("SELECT 1 FROM slot_reservation WHERE account_id = $1 AND kind = 'create'", [id])).rowCount).toBe(1);
  });

  it('SPEC-2/AC-13 alias không ở setup incomplete thì 409 không đổi gì và không lệnh Google nào; id lạ là 404', async () => {
    const { account } = await seedAccount(pool, { address: LAN, state: 'enabled', hubId });

    const refused = await retry(account.id);

    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { details?: { expectedState?: string } }).details?.expectedState).toBe('setup_incomplete');
    expect(google.calls).toHaveLength(0);
    expect((await accountRow(account.id)).state).toBe('enabled');
    expect((await retry('00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('SPEC-2/AC-101 alias ở setup incomplete trên hub-1, gửi lại với hub-2: từ chối, vẫn trên hub-1 ở setup incomplete, không lệnh nào tới Google', async () => {
    const id = await seedIncomplete();

    const response = await retry(id, { hub_id: hub2Id });

    expect(response.status).toBe(409);
    expect(google.calls).toHaveLength(0);
    expect(await accountRow(id)).toMatchObject({ state: 'setup_incomplete', hub_id: hubId });
    expect((await pool.query('SELECT hub_id FROM slot_reservation WHERE account_id = $1', [id])).rows).toEqual([{ hub_id: hubId }]);
  });

  it('SPEC-2/AC-150 alias sang setup incomplete sau lần chuyển lỗi, gửi lại và mọi bước cùng hai thư thử đạt: mọi lệnh tới hub-1, không lệnh nào tới hub-2, alias ở enabled', async () => {
    const id = await seedIncomplete();

    const response = await retry(id, { hub_id: hubId });

    expect(response.status).toBe(202);
    expect(((await response.json()) as RetryBody).state).toBe('enabled');
    expect(await accountRow(id)).toMatchObject({ state: 'enabled', hub_id: hubId });
    expect(google.membersOf(LAN)).toEqual([HUB]);
    expect(google.calls.length).toBeGreaterThan(0);
    expect(google.calls.some((call) => decodeURIComponent(call.path).includes(HUB2) || JSON.stringify(call.body ?? '').includes(HUB2))).toBe(false);
  });

  it('SPEC-2/AC-151 alias mang disabled_before_move, gửi lại đạt: ở disabled không phải enabled; admin bật lại thì enabled và cờ mất', async () => {
    const id = await seedIncomplete({ disabled_before_move: true });

    const body = (await (await retry(id)).json()) as RetryBody;

    expect(body.state).toBe('disabled');
    expect(await accountRow(id)).toMatchObject({ state: 'disabled', disabled_before_move: true });

    const enabled = await fetch(`${harness.baseUrl}/api/admin/accounts/${id}/enable`, { method: 'POST', headers: { cookie } });
    expect(enabled.status).toBe(200);
    expect(await accountRow(id)).toMatchObject({ state: 'enabled', disabled_before_move: false });
  });
});
