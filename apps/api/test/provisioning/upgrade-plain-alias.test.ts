import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditModule } from '../../src/audit/audit.module';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { PG_POOL } from '../../src/db/db.module';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { AddressLock } from '../../src/provisioning/address-lock';
import { AdminJobRepository } from '../../src/provisioning/admin-job.repository';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { JobsController } from '../../src/provisioning/jobs.controller';
import { GROUP_SETTINGS, GroupStep } from '../../src/provisioning/steps/group.step';
import { ProbeInboundStep } from '../../src/provisioning/steps/probe-inbound.step';
import { SendAsStep } from '../../src/provisioning/steps/send-as.step';
import { UpgradeController } from '../../src/provisioning/upgrade/upgrade.controller';
import { UpgradeService } from '../../src/provisioning/upgrade/upgrade.service';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-47, DSN-1/API-53..55, RZ-41: nâng cấp plain alias lên group trên AppModule thật + Postgres thật; Google và Gmail giả (HTTP thật), đồng hồ giả lập.
const PASSWORD = 'Aa1!aaaa';
const HUB1 = testAddress('hub1');
const PROBE = BASE_CONFIG_VALUES.probeMailbox;
const PHUC = 'phuc@inapps.net';
const AN_ADMIN = 'an.admin@inapps.net';

const google = new FakeGoogle();
const gmail = new FakeGmail();
const clock = new FakeClock();
let hub1Box: FakeMailbox;
let probeBox: FakeMailbox;
// Địa chỉ mà thư từ người ngoài group không tới (AC-88).
const undeliverable = new Set<string>();
const routed = new Set<string>();
// Send-as đã có trên hộp thư hub-1 (mỗi plain alias một mục).
const sendAsSeeded: string[] = [];
const deliverPending = (): void => {
  for (const message of probeBox.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    const to = /^To: (.*)$/m.exec(message.raw)?.[1]?.trim().toLowerCase() ?? '';
    if (!undeliverable.has(to)) hub1Box.deliver({ raw: message.raw, labelIds: ['INBOX'] });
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

// ProvisioningModule chưa nối các lớp nâng cấp (provisioning.module.ts nằm ngoài Files của TK-47): test cấp bản dựng từ chính các lớp thật.
@Global()
@Module({
  imports: [AuditModule],
  controllers: [UpgradeController, JobsController],
  providers: [
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: gmail.baseUrl }) },
    { provide: AdminJobRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new AdminJobRepository(pool) },
    {
      provide: UpgradeService,
      inject: [PG_POOL, DirectoryClient, GmailMailClient, GmailSendAsClient, AdminJobRepository],
      useFactory: (pool: Pool, directory: DirectoryClient, mail: GmailMailClient, sendAs: GmailSendAsClient, jobs: AdminJobRepository) =>
        new UpgradeService({
          pool,
          addressLock: new AddressLock(pool),
          directory,
          mail,
          group: new GroupStep(directory, new DirectoryConflictChecker(directory)),
          sendAs: new SendAsStep(sendAs),
          inbound: new ProbeInboundStep(mail, PROBE),
          jobs,
          clock: timer,
        }),
    },
  ],
  exports: [DirectoryClient, GmailSendAsClient, GmailMailClient, AdminJobRepository, UpgradeService],
})
class UpgradeTestModule {}

interface JobBody {
  kind: string;
  status: string;
  items: { account_id: string; result: string; error: string | null; downtime_ms: number | null }[];
}

const WRITE_OPERATIONS = ['groups.insert', 'groups.delete', 'members.insert', 'members.delete', 'groupssettings.update', 'sendAs.create', 'sendAs.delete', 'users.aliases.insert', 'users.aliases.delete'];

describe('nâng cấp plain alias lên group (PLAN-3/TK-47)', () => {
  let harness: Harness;
  let pool: Pool;
  let hub1Id: string;
  let cookie: string;

  beforeAll(async () => {
    await google.start();
    await gmail.start();
    harness = await startHarness([UpgradeTestModule]);
    pool = harness.pool;
    // Bảng kết quả job (0044) và kind 'upgrade' (0047) không nằm trong nhóm migration của harness: áp riêng trên DB của harness.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0044_admin_job.sql'), 'utf8'));
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0047_admin_job_upgrade.sql'), 'utf8'));
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    cookie = await login(admin.address);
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
    sendAsSeeded.length = 0;
    undeliverable.clear();
    google.addUser(HUB1);
    google.addMailbox(HUB1, { token: `token-${HUB1}` });
    hub1Box = gmail.addMailbox(HUB1, { token: `token-${HUB1}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    for (const table of ['admin_job', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias' OR address = $1)", [AN_ADMIN]);
    await pool.query("DELETE FROM account WHERE role = 'alias' OR address = $1", [AN_ADMIN]);
    await pool.query('DELETE FROM hub');
    hub1Id = await seedHub(pool, { address: HUB1, capacity: 30 });
  });

  async function login(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  const post = (path: string, body: unknown) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

  // Plain alias trên hub-1: alias của user hub-1 (users.aliases), send-as trên hộp thư hub-1, `mails` thư gửi tới địa chỉ.
  const seedPlain = async (address: string, mails = 0): Promise<string> => {
    const { account } = await seedAccount(pool, { address, hubId: hub1Id });
    google.addUserAlias(HUB1, address);
    sendAsSeeded.push(address);
    google.addMailbox(HUB1, { token: `token-${HUB1}`, sendAs: sendAsSeeded.map((email) => ({ sendAsEmail: email, verificationStatus: 'accepted' })) });
    for (let index = 0; index < mails; index += 1) hub1Box.deliver({ raw: `From: khach${index}@example.com\r\nTo: ${address}\r\nSubject: thu ${index}\r\n\r\nnoi dung`, labelIds: ['INBOX'] });
    return account.id;
  };
  const seedGroup = async (address: string): Promise<string> => {
    const { account } = await seedAccount(pool, { address, hubId: hub1Id });
    google.addGroup(address, { members: [HUB1], settings: { ...GROUP_SETTINGS } });
    return account.id;
  };
  const waitForJob = async (jobId: string): Promise<JobBody> => {
    for (let attempt = 0; attempt < 600; attempt += 1) {
      const body = (await (await fetch(`${harness.baseUrl}/api/admin/jobs/${jobId}`, { headers: { cookie } })).json()) as JobBody;
      if (body.status === 'done') return body;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('job chưa xong');
  };
  const upgrade = async (addresses: string[]): Promise<JobBody> => {
    const response = await post('/api/admin/upgrades', { addresses });
    expect(response.status).toBe(202);
    return waitForJob(((await response.json()) as { job_id: string }).job_id);
  };
  const mailIds = (address: string): string[] =>
    hub1Box
      .messages()
      .filter((message) => new RegExp(`^To: ${address.replace(/\./g, '\\.')}`, 'm').test(message.raw))
      .map((message) => message.id)
      .sort();
  const writes = () => google.calls.filter((call) => WRITE_OPERATIONS.includes(call.operation));
  const jobCount = async () => Number((await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM admin_job')).rows[0]!.n);
  const aliasesOnHub = async (): Promise<string[]> => {
    const response = await fetch(`${google.baseUrl}/admin/directory/v1/users/${encodeURIComponent(HUB1)}/aliases`, { headers: { authorization: `Bearer token-${BASE_CONFIG_VALUES.directoryAdmin}` } });
    const body = (await response.json()) as { aliases?: { alias: string }[] };
    return (body.aliases ?? []).map((entry) => entry.alias);
  };

  it('SPEC-2/AC-58 "phuc@inapps.net" có 12 thư trên hub-1 và một địa chỉ đã là group: phuc thành group có hub-1, send-as còn, 12 thư giống hệt, thư thử từ người ngoài tới, báo downtime; địa chỉ group bị bỏ qua', async () => {
    const id = await seedPlain(PHUC, 12);
    const groupAddress = testAddress('dagroup');
    const groupId = await seedGroup(groupAddress);
    const before = mailIds(PHUC);
    expect(before).toHaveLength(12);

    const job = await upgrade([PHUC, groupAddress]);

    expect(job.kind).toBe('upgrade');
    expect(job.items).toMatchObject([
      { account_id: id, result: 'done', error: null },
      { account_id: groupId, result: 'done', error: null },
    ]);
    expect(google.membersOf(PHUC)).toEqual([HUB1]);
    expect(await aliasesOnHub()).not.toContain(PHUC);
    // Giữ send-as: không xóa send-as nào trên hub-1.
    expect(google.calls.some((call) => call.operation === 'sendAs.delete')).toBe(false);
    expect((await fetch(`${google.baseUrl}/gmail/v1/users/me/settings/sendAs/${encodeURIComponent(PHUC)}`, { headers: { authorization: `Bearer token-${HUB1}` } })).status).toBe(200);
    // Danh sách 12 thư giống hệt trước; thư thử từ hộp thư kiểm tra (ngoài group) tới hub-1.
    const after = (mailIds(PHUC)).filter((mailId) => !hub1Box.message(mailId)!.raw.includes(`From: ${PROBE}`));
    expect(after).toEqual(before);
    expect(hub1Box.messages().some((message) => message.raw.includes(`From: ${PROBE}`) && message.raw.includes(`To: ${PHUC}`))).toBe(true);
    const downtime = job.items[0]!.downtime_ms;
    expect(Number.isInteger(downtime)).toBe(true);
    expect(downtime).toBeGreaterThanOrEqual(0);
    // Địa chỉ đã là group: không lệnh ghi nào nhắm tới nó.
    expect(writes().some((call) => call.path.includes(encodeURIComponent(groupAddress)) || call.path.includes(groupAddress))).toBe(false);
  });

  it('SPEC-2/AC-88 nâng cấp 3 plain alias, thư thử tới địa chỉ thứ 2 không tới trong 10 phút: địa chỉ 1 nâng cấp, dừng ở địa chỉ 2, địa chỉ 3 chưa bị đổi', async () => {
    const [a1, a2, a3] = [testAddress('up1'), testAddress('up2'), testAddress('up3')];
    const ids = [await seedPlain(a1), await seedPlain(a2), await seedPlain(a3)];
    undeliverable.add(a2);

    const job = await upgrade([a1, a2, a3]);

    expect(job.items.map((item) => [item.account_id, item.result])).toEqual([
      [ids[0], 'done'],
      [ids[1], 'error'],
      [ids[2], 'pending'],
    ]);
    expect(job.items[1]!.error).toContain('probe_inbound');
    expect(google.hasGroup(a1)).toBe(true);
    expect(google.hasGroup(a3)).toBe(false);
    expect(await aliasesOnHub()).toContain(a3);
    expect(writes().some((call) => call.path.includes(encodeURIComponent(a3)) || call.path.includes(a3) || JSON.stringify(call.body ?? '').includes(a3))).toBe(false);
  });

  it('SPEC-2/AC-89 lệnh ở AC-88 đã dừng: rollback địa chỉ 2 về plain alias, chạy lại lệnh bỏ qua địa chỉ 1', async () => {
    const [a1, a2, a3] = [testAddress('up1'), testAddress('up2'), testAddress('up3')];
    await seedPlain(a1);
    await seedPlain(a2);
    await seedPlain(a3);
    undeliverable.add(a2);
    await upgrade([a1, a2, a3]);

    const rollback = await post(`/api/admin/upgrades/${encodeURIComponent(a2)}/rollback`, {});

    expect(rollback.status).toBe(200);
    expect(google.hasGroup(a2)).toBe(false);
    expect(await aliasesOnHub()).toContain(a2);

    undeliverable.clear();
    google.calls.length = 0;
    const again = await upgrade([a1, a2, a3]);
    expect(again.items.map((item) => item.result)).toEqual(['done', 'done', 'done']);
    expect(writes().some((call) => call.path.includes(encodeURIComponent(a1)) || call.path.includes(a1) || JSON.stringify(call.body ?? '').includes(a1))).toBe(false);
    expect(google.hasGroup(a2)).toBe(true);
    expect(google.hasGroup(a3)).toBe(true);
  });

  it('SPEC-2/AC-133 plain alias "phuc@inapps.net" và login admin "an.admin@inapps.net": chạy thử liệt kê phuc và không đổi gì; chạy thật không đụng tới an.admin', async () => {
    await seedPlain(PHUC, 1);
    await seedAccount(pool, { address: AN_ADMIN, role: 'admin', hubId: null });

    const preview = await post('/api/admin/upgrades/preview', { addresses: [PHUC, AN_ADMIN] });

    expect(preview.status).toBe(200);
    const items = ((await preview.json()) as { items: { address: string; action: string }[] }).items;
    expect(items).toContainEqual({ address: PHUC, action: 'upgrade' });
    expect(items.find((item) => item.address === AN_ADMIN)?.action).not.toBe('upgrade');
    expect(writes()).toEqual([]);
    expect(await jobCount()).toBe(0);
    expect(google.hasGroup(PHUC)).toBe(false);

    const job = await upgrade([PHUC, AN_ADMIN]);

    expect(job.items).toHaveLength(1);
    expect(job.items[0]!.result).toBe('done');
    expect(writes().some((call) => call.path.includes(encodeURIComponent(AN_ADMIN)) || call.path.includes(AN_ADMIN) || JSON.stringify(call.body ?? '').includes(AN_ADMIN))).toBe(false);
  });
});
