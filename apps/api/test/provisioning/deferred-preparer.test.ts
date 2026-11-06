import 'reflect-metadata';
import { Global, Logger, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { READ_BACK_CLOCK } from '../../src/provisioning/cleanup/resource-remover';
import { DEFERRED_NOTE } from '../../src/provisioning/workspace-preparer.port';
import { DeferredWorkspacePreparer } from '../../src/provisioning/deferred-workspace-preparer';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-54, SPEC-2/R-04, SPEC-2/AC-12: lịch và thư mục tạm hoãn. AppModule thật + Postgres thật; Google giả cho Directory, send-as và hai thư thử,
// KHÔNG cấp WORKSPACE_PREPARER: bản của production (DeferredWorkspacePreparer) phải tự có mặt.
const PASSWORD = 'Aa1!aaaa';
const STRONG = 'Mk9!mkmkmk';
const HUB = testAddress('hub1');
const PROBE = BASE_CONFIG_VALUES.probeMailbox;
const LAN = testAddress('lan');

const google = new FakeGoogle();
const gmail = new FakeGmail();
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

@Global()
@Module({
  providers: [
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: gmail.baseUrl }) },
    { provide: READ_BACK_CLOCK, useValue: timer },
  ],
  exports: [DirectoryClient, GmailSendAsClient, GmailMailClient, READ_BACK_CLOCK],
})
class GoogleTestModule {}

describe('bước lịch và thư mục tạm hoãn (PLAN-3/TK-54)', () => {
  let harness: Harness;
  let pool: Pool;
  let hubId: string;
  let cookie: string;
  const warn = vi.spyOn(Logger.prototype, 'warn');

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
    warn.mockClear();
    google.addUser(HUB);
    google.addMailbox(HUB);
    hubBox = gmail.addMailbox(HUB, { token: `token-${HUB}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    for (const table of ['provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool, { address: HUB, capacity: 30 });
  });

  const json = { 'content-type': 'application/json' };
  const create = () =>
    fetch(`${harness.baseUrl}/api/admin/aliases`, { method: 'POST', headers: { ...json, cookie }, body: JSON.stringify({ address: LAN, display_name: 'Lan', hub_id: hubId, password: STRONG }) });

  it('SPEC-2/AC-12 tạo alias khi chưa có WORKSPACE_PREPARER thật: 202 (hết 501), alias lên enabled, calendar và drive_folder done, log warn nói chưa thực hiện', async () => {
    const response = await create();

    expect(response.status).toBe(202);
    const body = (await response.json()) as { account_id: string; state: string; steps: { step: string; status: string }[] };
    expect(body.state).toBe('enabled');
    expect(body.steps.map((item) => [item.step, item.status])).toEqual([
      ['group', 'done'],
      ['send_as', 'done'],
      ['calendar', 'done'],
      ['drive_folder', 'done'],
      ['probe_inbound', 'done'],
      ['probe_outbound', 'done'],
    ]);
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.some((message) => message.includes('calendar') && message.includes('chưa thực hiện'))).toBe(true);
    expect(messages.some((message) => message.includes('drive_folder') && message.includes('chưa thực hiện'))).toBe(true);
  });

  it('SPEC-2/R-04 hai bước hoãn mang dấu "chưa thực hiện" ở dòng bước, trong kết quả tạo và trong GET steps; các bước thật không có dấu', async () => {
    const body = (await (await create()).json()) as { account_id: string; steps: { step: string; error: string | null }[] };
    const listed = (await (await fetch(`${harness.baseUrl}/api/admin/aliases/${body.account_id}/steps`, { headers: { cookie } })).json()) as { steps: { step: string; status: string; error: string | null }[] };

    for (const steps of [body.steps, listed.steps]) {
      expect(steps.map((item) => [item.step, item.error])).toEqual([
        ['group', null],
        ['send_as', null],
        ['calendar', DEFERRED_NOTE],
        ['drive_folder', DEFERRED_NOTE],
        ['probe_inbound', null],
        ['probe_outbound', null],
      ]);
    }
    expect(listed.steps.find((item) => item.step === 'calendar')!.status).toBe('done');
  });

  it('SPEC-2/AC-12 gửi lại alias đã enabled không đổi gì: khác 501, các bước giữ nguyên, alias vẫn enabled', async () => {
    const created = (await (await create()).json()) as { account_id: string };
    const query = 'SELECT step, status, finished_at FROM provisioning_step WHERE account_id = $1 ORDER BY step';
    const before = await pool.query(query, [created.account_id]);

    const retry = await fetch(`${harness.baseUrl}/api/admin/aliases/${created.account_id}/retry`, { method: 'POST', headers: { ...json, cookie }, body: '{}' });

    expect(retry.status).not.toBe(501);
    expect((await pool.query(query, [created.account_id])).rows).toEqual(before.rows);
    expect((await pool.query('SELECT state FROM account WHERE id = $1', [created.account_id])).rows[0]).toEqual({ state: 'enabled' });
  });

  it('SPEC-2/R-04 DeferredWorkspacePreparer: ensure không ném và không gọi Google, has trả true để read-back của bước đạt', async () => {
    const preparer = new DeferredWorkspacePreparer();
    const target = { address: LAN, hubAddress: HUB };
    const flow = undefined as never;

    await expect(preparer.ensureCalendar(flow, target)).resolves.toBeUndefined();
    await expect(preparer.ensureDriveFolder(flow, target)).resolves.toBeUndefined();
    expect(await preparer.hasCalendar(flow, target)).toBe(true);
    expect(await preparer.hasDriveFolder(flow, target)).toBe(true);
    expect([...preparer.deferredSteps].sort()).toEqual(['calendar', 'drive_folder']);
  });
});
