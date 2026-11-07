import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STAGED_FILE_CLEANER, type StagedFileCleaner } from '../../src/accounts/account-delete.service';
import { createLogger } from '../../src/common/logging/logger';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { GoogleAuthService, type GoogleAccessRequest } from '../../src/google/google-auth.service';
import type { ReadBackClock } from '../../src/google/read-back';
import { createMigrateCommand } from '../../src/ops-cli/migrate/migrate.command';
import type { OldAlias, OldApp } from '../../src/ops-cli/migrate/old-app.reader';
import { AddressLock } from '../../src/provisioning/address-lock';
import { READ_BACK_CLOCK } from '../../src/provisioning/cleanup/resource-remover';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { ProvisioningStepRepository } from '../../src/provisioning/provisioning-step.repository';
import { ReadyService } from '../../src/provisioning/ready.service';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import type { ProbeInboundStep } from '../../src/provisioning/steps/probe-inbound.step';
import type { ProbeOutboundStep } from '../../src/provisioning/steps/probe-outbound.step';
import { InMemoryWorkspacePreparer, WORKSPACE_PREPARER } from '../../src/provisioning/workspace-preparer.port';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-37, DSN-1/RZ-43: gửi lại và xóa sau khi chuyển dữ liệu. AppModule thật + Postgres thật; `ops-cli migrate --apply` chạy trên cùng cơ sở dữ liệu,
// Google giả qua HTTP thật; hai thư thử là bước giả đạt hoặc không đạt (đến không tới trong 10 phút) nhưng ReadyService thật.
const PASSWORD = 'Aa1!aaaa';
const HASH = '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ012345';
const HUB = testAddress('hub1');
const EM = testAddress('em');
const PHUC = testAddress('phuc');

const google = new FakeGoogle();
const preparer = new InMemoryWorkspacePreparer();
const clock = new FakeClock();
const gmail = new FakeGmail();
const PROBE = BASE_CONFIG_VALUES.probeMailbox;
let hubBox: FakeMailbox;
let probeBox: FakeMailbox;
const routed = new Set<string>();
// Thư thử chỉ đến nơi khi probesPass (lần gửi lại); lần chuyển dùng bước giả không đạt.
const deliverPending = (): void => {
  if (!probesPass) return;
  for (const [from, to] of [[probeBox, hubBox], [hubBox, probeBox]] as const) {
    for (const message of from.sent) {
      if (routed.has(message.id)) continue;
      routed.add(message.id);
      to.deliver({ raw: message.raw });
    }
  }
};
const timer: ReadBackClock = {
  now: clock.now,
  sleep: async (ms) => {
    clock.advance(ms);
    deliverPending();
  },
};
const stagedFiles: StagedFileCleaner = { removeAllForAlias: async () => undefined };
const tokens = { getAccessToken: async (request: GoogleAccessRequest): Promise<string> => `token-${request.mailbox}` };
let probesPass = false;
const probe = (name: string) => ({ name, run: async () => (probesPass ? { status: 'done' } : { status: 'failed', failure: { kind: 'timeout', message: `${name} không tới trong 10 phút` } }) });
const readyOf = (pool: Pool) =>
  new ReadyService(pool, new ProvisioningStepRepository(pool), probe('probe_inbound') as unknown as ProbeInboundStep, probe('probe_outbound') as unknown as ProbeOutboundStep);
const directoryOf = () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl });

// AccountsModule dựng AliasResendService và AccountDeleteService bằng factory (PLAN-3/TK-53); test chỉ cấp Google, Gmail giả, đồng hồ và cổng dọn tệp tạm rỗng.
@Global()
@Module({
  providers: [
    { provide: GoogleAuthService, useValue: tokens },
    { provide: DirectoryClient, useFactory: directoryOf },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: gmail.baseUrl }) },
    { provide: WORKSPACE_PREPARER, useValue: preparer },
    { provide: READ_BACK_CLOCK, useValue: timer },
    { provide: STAGED_FILE_CLEANER, useValue: stagedFiles },
  ],
  exports: [GoogleAuthService, DirectoryClient, GmailSendAsClient, GmailMailClient, WORKSPACE_PREPARER, READ_BACK_CLOCK, STAGED_FILE_CLEANER],
})
class GoogleTestModule {}

describe('gửi lại và xóa sau khi chuyển dữ liệu (PLAN-3/TK-37)', () => {
  let harness: Harness;
  let pool: Pool;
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
    probesPass = false;
    google.addUser(HUB);
    google.addMailbox(HUB, { token: `token-${HUB}` });
    hubBox = gmail.addMailbox(HUB, { token: `token-${HUB}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    for (const table of ['cleanup_leftover', 'provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
  });

  const alias = (address: string, fields: Partial<OldAlias>): OldAlias => ({
    address,
    displayName: 'Ten Cu',
    role: 'alias',
    passwordHash: HASH,
    hubAddress: HUB,
    state: 'enabled',
    leftovers: [],
    ...fields,
  });
  const migrate = (old: OldApp) =>
    createMigrateCommand({
      logger: createLogger({ stream: { write: () => undefined } }),
      reader: { read: async () => old },
      open: () => ({ pool, close: async () => undefined }),
      google: () => ({ lock: new AddressLock(pool), slots: new SlotReservationService(pool, new HubRepository(pool), new HubLoadReader(directoryOf())), ready: readyOf(pool), clock: new FakeClock() }),
    }).run(['--apply'], { out: () => undefined, err: () => undefined });
  const row = async (address: string) =>
    (await pool.query<{ id: string; state: string; migrated_disabled: boolean }>('SELECT id, state, migrated_disabled FROM account WHERE address = $1', [address])).rows[0];
  const post = (path: string) => fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{}' });

  it('SPEC-2/AC-124 em disabled ở app cũ, thư thử không tới trong 10 phút: sau chuyển ở setup incomplete; gửi lại đạt thì disabled không phải enabled; admin bật lại thì enabled', async () => {
    google.addGroup(EM, { members: [HUB] });

    expect(await migrate({ hubs: [{ address: HUB, state: 'enabled' }], aliases: [alias(EM, { state: 'disabled' })] })).toBe(1);
    const migrated = (await row(EM))!;
    expect(migrated).toMatchObject({ state: 'setup_incomplete', migrated_disabled: true });

    probesPass = true;
    const resend = await post(`/api/admin/aliases/${migrated.id}/retry`);

    expect(resend.status).toBe(202);
    expect(((await resend.json()) as { state: string }).state).toBe('disabled');
    expect(await row(EM)).toMatchObject({ state: 'disabled', migrated_disabled: true });
    expect((await pool.query('SELECT 1 FROM slot_reservation WHERE account_id = $1', [migrated.id])).rowCount).toBe(0);

    expect((await post(`/api/admin/accounts/${migrated.id}/enable`)).status).toBe(200);
    expect(await row(EM)).toMatchObject({ state: 'enabled', migrated_disabled: false });
  });

  it('SPEC-2/AC-125 phuc clean-up pending ở app cũ, còn sót group: sau chuyển ở clean-up pending không qua kiểm ready; Delete gỡ được group thì phuc bị xóa', async () => {
    google.addGroup(PHUC, { members: [HUB] });

    expect(await migrate({ hubs: [{ address: HUB, state: 'enabled' }], aliases: [alias(PHUC, { state: 'cleanup_pending', leftovers: ['group'] })] })).toBe(0);
    const migrated = (await row(PHUC))!;
    expect(migrated.state).toBe('cleanup_pending');
    expect((await pool.query('SELECT 1 FROM provisioning_step WHERE account_id = $1', [migrated.id])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM slot_reservation WHERE account_id = $1', [migrated.id])).rowCount).toBe(0);

    const response = await fetch(`${harness.baseUrl}/api/admin/accounts/${migrated.id}`, { method: 'DELETE', headers: { cookie, 'x-confirm-address': PHUC } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(await row(PHUC)).toBeUndefined();
    expect(google.hasGroup(PHUC)).toBe(false);
    expect((await pool.query('SELECT 1 FROM cleanup_leftover WHERE account_id = $1', [migrated.id])).rowCount).toBe(0);
  });
});
