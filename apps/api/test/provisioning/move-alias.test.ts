import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditModule } from '../../src/audit/audit.module';
import { SessionRepository } from '../../src/auth/session.repository';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { PG_POOL } from '../../src/db/db.module';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { AddressLock } from '../../src/provisioning/address-lock';
import { AdminJobRepository } from '../../src/provisioning/admin-job.repository';
import { READ_BACK_CLOCK } from '../../src/provisioning/cleanup/resource-remover';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { JobsController } from '../../src/provisioning/jobs.controller';
import { COPY_PORT, InMemoryCopyPort } from '../../src/provisioning/move/copy.port';
import { MovePlanService } from '../../src/provisioning/move/move-plan.service';
import { MoveRunner, isSendBlocked } from '../../src/provisioning/move/move-runner';
import { MovesController } from '../../src/provisioning/move/moves.controller';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { GROUP_SETTINGS, GroupStep } from '../../src/provisioning/steps/group.step';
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

// PLAN-3/TK-39, DSN-1/API-46..48, RZ-40: chuyển alias giữa các hub trên AppModule thật + Postgres thật; Google và Gmail giả (HTTP thật), đồng hồ giả lập.
const PASSWORD = 'Aa1!aaaa';
const HUB1 = testAddress('hub1');
const HUB2 = testAddress('hub2');
const HUB4 = testAddress('hub4');
const PROBE = BASE_CONFIG_VALUES.probeMailbox;
const CHI = testAddress('chi');
const AN = testAddress('an');

const google = new FakeGoogle();
const gmail = new FakeGmail();
const copy = new InMemoryCopyPort();
const clock = new FakeClock();
let hub2Box: FakeMailbox;
let probeBox: FakeMailbox;
// AC-57: Gmail đổi From thành địa chỉ hub khi send-as chưa có hiệu lực; test bật cờ này để giả lập.
let rewriteFromToHub = false;
const routed = new Set<string>();
const deliverPending = (): void => {
  for (const message of probeBox.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    hub2Box.deliver({ raw: message.raw });
  }
  for (const message of hub2Box.sent) {
    if (routed.has(message.id)) continue;
    routed.add(message.id);
    const raw = rewriteFromToHub ? message.raw.replace(/^From: .*$/m, `From: ${HUB2}`) : message.raw;
    probeBox.deliver({ raw });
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

// ProvisioningModule chưa nối các lớp chuyển hub (provisioning.module.ts nằm ngoài Files của TK-39): test cấp bản dựng từ chính các lớp thật.
@Global()
@Module({
  imports: [AuditModule],
  controllers: [MovesController, JobsController],
  providers: [
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: gmail.baseUrl }) },
    { provide: WORKSPACE_PREPARER, useValue: new InMemoryWorkspacePreparer() },
    { provide: READ_BACK_CLOCK, useValue: timer },
    { provide: COPY_PORT, useValue: copy },
    { provide: AdminJobRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new AdminJobRepository(pool) },
    {
      provide: MovePlanService,
      inject: [PG_POOL, DirectoryClient],
      useFactory: (pool: Pool, directory: DirectoryClient) => new MovePlanService({ pool, hubs: new HubRepository(pool), loads: new HubLoadReader(directory) }),
    },
    {
      provide: MoveRunner,
      inject: [PG_POOL, DirectoryClient, GmailMailClient, GmailSendAsClient, AdminJobRepository],
      useFactory: (pool: Pool, directory: DirectoryClient, mail: GmailMailClient, sendAs: GmailSendAsClient, jobs: AdminJobRepository) => {
        const hubs = new HubRepository(pool);
        return new MoveRunner({
          pool,
          addressLock: new AddressLock(pool),
          slots: new SlotReservationService(pool, hubs, new HubLoadReader(directory)),
          sessions: new SessionRepository(pool),
          directory,
          group: new GroupStep(directory, new DirectoryConflictChecker(directory)),
          sendAs: new SendAsStep(sendAs),
          inbound: new ProbeInboundStep(mail, PROBE),
          outbound: new ProbeOutboundStep(mail, PROBE),
          copy,
          jobs,
          clock: timer,
        });
      },
    },
  ],
  exports: [DirectoryClient, GmailSendAsClient, GmailMailClient, WORKSPACE_PREPARER, READ_BACK_CLOCK, COPY_PORT, AdminJobRepository, MovePlanService, MoveRunner],
})
class MoveTestModule {}

interface JobBody {
  kind: string;
  status: string;
  items: { account_id: string; result: string; error: string | null; downtime_ms: number | null; uncopied: string[] }[];
}

const WRITE_OPERATIONS = ['groups.insert', 'groups.delete', 'members.insert', 'members.delete', 'groupssettings.update', 'sendAs.create', 'sendAs.delete', 'users.aliases.insert', 'users.aliases.delete'];

describe('chuyển alias giữa các hub (PLAN-3/TK-39)', () => {
  let harness: Harness;
  let pool: Pool;
  let hub1Id: string;
  let hub2Id: string;
  let cookie: string;

  beforeAll(async () => {
    await google.start();
    await gmail.start();
    harness = await startHarness([MoveTestModule]);
    pool = harness.pool;
    // Bảng kết quả job (0044) không nằm trong nhóm migration của harness: áp riêng trên DB của harness.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0044_admin_job.sql'), 'utf8'));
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
    copy.reset();
    routed.clear();
    rewriteFromToHub = false;
    for (const hub of [HUB1, HUB2, HUB4]) {
      google.addUser(hub);
      google.addMailbox(hub, { token: `token-${hub}` });
    }
    hub2Box = gmail.addMailbox(HUB2, { token: `token-${HUB2}` });
    probeBox = gmail.addMailbox(PROBE, { token: `token-${PROBE}` });
    for (const table of ['admin_job', 'provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    hub1Id = await seedHub(pool, { address: HUB1, capacity: 30 });
    hub2Id = await seedHub(pool, { address: HUB2, capacity: 30 });
  });

  async function login(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  const post = (path: string, body: unknown) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

  // Alias enabled trên hub-1 như sau một lần cấp phát: group của địa chỉ có hub-1 là thành viên duy nhất, send-as trên hộp thư hub-1.
  const seedAlias = async (address: string, state = 'enabled'): Promise<string> => {
    const { account } = await seedAccount(pool, { address, state: state as never, hubId: hub1Id });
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
  const move = async (accountIds: string[], targetHubId: string): Promise<JobBody> => {
    const response = await post('/api/admin/moves', { account_ids: accountIds, target_hub_id: targetHubId });
    expect(response.status).toBe(202);
    return waitForJob(((await response.json()) as { job_id: string }).job_id);
  };
  const accountRow = async (id: string) => (await pool.query<{ state: string; hub_id: string }>('SELECT state, hub_id FROM account WHERE id = $1', [id])).rows[0];
  const reservations = async () => (await pool.query('SELECT account_id, hub_id, kind FROM slot_reservation ORDER BY kind')).rows;
  const jobCount = async () => Number((await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM admin_job')).rows[0]!.n);
  const writes = () => google.calls.filter((call) => WRITE_OPERATIONS.includes(call.operation));

  it('SPEC-2/AC-37 tài khoản đã deleted: tắt, bật lại, xóa hay chuyển hub đều trả not found', async () => {
    const id = await seedAlias(CHI);
    await pool.query('DELETE FROM account WHERE id = $1', [id]);

    const disable = await post(`/api/admin/accounts/${id}/disable`, {});
    const enable = await post(`/api/admin/accounts/${id}/enable`, {});
    const remove = await fetch(`${harness.baseUrl}/api/admin/accounts/${id}`, { method: 'DELETE', headers: { cookie, 'x-confirm-address': CHI } });
    const moved = await post('/api/admin/moves', { account_ids: [id], target_hub_id: hub2Id });
    const preview = await post('/api/admin/moves/preview', { account_ids: [id], target_hub_id: hub2Id });

    expect([disable.status, enable.status, remove.status, moved.status, preview.status]).toEqual([404, 404, 404, 404, 404]);
    expect(await jobCount()).toBe(0);
    expect(writes()).toEqual([]);
  });

  it('SPEC-2/AC-56 hub-4 đang 28/30, chạy thử chuyển 3 alias sang hub-4: dừng trước khi ghi, báo chỉ còn 2 chỗ cho 3 alias', async () => {
    const hub4Id = await seedHub(pool, { address: HUB4, capacity: 30 });
    for (let index = 0; index < 28; index += 1) google.addGroup(testAddress(`g${index}`), { members: [HUB4] });
    const ids = [await seedAlias(testAddress('m1')), await seedAlias(testAddress('m2')), await seedAlias(testAddress('m3'))];

    const preview = await post('/api/admin/moves/preview', { account_ids: ids, target_hub_id: hub4Id });

    expect(preview.status).toBe(409);
    expect(((await preview.json()) as { details: unknown }).details).toEqual({ free_on_target: 2, requested: 3 });
    const started = await post('/api/admin/moves', { account_ids: ids, target_hub_id: hub4Id });
    expect(started.status).toBe(409);
    expect(await reservations()).toEqual([]);
    expect(await jobCount()).toBe(0);
    expect(writes()).toEqual([]);
    for (const id of ids) expect(await accountRow(id)).toMatchObject({ hub_id: hub1Id, state: 'enabled' });
  });

  it('SPEC-2/AC-56 chạy thử đủ chỗ: trả từng mục, chỗ trống và ok, không ghi gì', async () => {
    const ids = [await seedAlias(CHI), await seedAlias(AN)];

    const preview = await post('/api/admin/moves/preview', { account_ids: ids, target_hub_id: hub2Id });

    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual({
      items: [
        { account_id: ids[0], address: CHI, from_hub_id: hub1Id, action: 'move' },
        { account_id: ids[1], address: AN, from_hub_id: hub1Id, action: 'move' },
      ],
      free_on_target: 30,
      ok: true,
    });
    expect(await reservations()).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it('SPEC-2/AC-123 chuyển "chi" sang hub-2, mọi bước đạt: lệnh xóa địa chỉ ở hub-1 trước lệnh thêm vào hub-2, không lệnh thêm nào trước đó', async () => {
    const id = await seedAlias(CHI);

    const job = await move([id], hub2Id);

    expect(job.items).toMatchObject([{ account_id: id, result: 'done', error: null }]);
    const order = writes().map((call) => call.operation);
    const deleted = order.indexOf('groups.delete');
    expect(deleted).toBeGreaterThanOrEqual(0);
    expect(order.slice(0, deleted).filter((operation) => ['groups.insert', 'members.insert'].includes(operation))).toEqual([]);
    expect(order.indexOf('groups.insert')).toBeGreaterThan(deleted);
    expect(google.membersOf(CHI)).toEqual([HUB2]);
    // Tạo lại send-as trên hub đích; tài khoản trỏ hub-2; mọi chỗ giữ đã nhả.
    expect(google.calls.some((call) => call.operation === 'sendAs.create' && call.authorization === `Bearer token-${HUB2}`)).toBe(true);
    expect(await accountRow(id)).toMatchObject({ hub_id: hub2Id, state: 'enabled' });
    expect(await reservations()).toEqual([]);
  });

  it('SPEC-2/AC-71 "chi" có 3 thư, 1 sự kiện và 2 file trên hub-1: chỉ xong khi cả sáu đã ở hub-2, sau đó alias thấy đủ từ hub-2', async () => {
    const id = await seedAlias(CHI);
    copy.seed(HUB1, CHI, { mail: ['m1', 'm2', 'm3'], events: ['e1'], files: ['f1', 'f2'] });
    let doneBeforeCopy: boolean | undefined;
    copy.onCopy = async () => {
      doneBeforeCopy = (await pool.query("SELECT 1 FROM admin_job_item WHERE account_id = $1 AND result = 'done'", [id])).rowCount !== 0;
    };

    const job = await move([id], hub2Id);

    expect(doneBeforeCopy).toBe(false);
    expect(job.items).toMatchObject([{ account_id: id, result: 'done', uncopied: [] }]);
    expect(copy.itemsAt(HUB2, CHI)).toEqual({ mail: ['m1', 'm2', 'm3'], events: ['e1'], files: ['f1', 'f2'] });
    expect(await accountRow(id)).toMatchObject({ hub_id: hub2Id });
  });

  it('SPEC-2/AC-79 "chi" có 1 phiên đang mở, bắt đầu chuyển: phiên trả 401 ở request tiếp theo; trong lúc chuyển alias không gửi được thư', async () => {
    const id = await seedAlias(CHI);
    const aliasCookie = await login(CHI);
    expect((await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie: aliasCookie } })).status).toBe(200);
    let blockedDuringMove: boolean | undefined;
    copy.onCopy = async () => {
      blockedDuringMove = await isSendBlocked(pool, id);
    };

    await move([id], hub2Id);

    expect(blockedDuringMove).toBe(true);
    expect((await fetch(`${harness.baseUrl}/probe/whoami`, { headers: { cookie: aliasCookie } })).status).toBe(401);
    expect(await isSendBlocked(pool, id)).toBe(false);
  });

  it('SPEC-2/AC-80 alias đã chuyển xong: kết quả nêu thời gian địa chỉ không nhận thư', async () => {
    const id = await seedAlias(CHI);

    const job = await move([id], hub2Id);

    const downtime = job.items[0]!.downtime_ms;
    expect(Number.isInteger(downtime)).toBe(true);
    expect(downtime).toBeGreaterThanOrEqual(0);
    expect(await (await fetch(`${harness.baseUrl}/api/admin/jobs/00000000-0000-4000-8000-000000000000`, { headers: { cookie } })).status).toBe(404);
  });

  it('SPEC-2/AC-57 hub-2 đã giữ địa chỉ nhưng thư thử từ alias tới với From là địa chỉ hub-2: chưa tính đã chuyển, không gửi được, kết quả là lỗi', async () => {
    const id = await seedAlias(CHI);
    rewriteFromToHub = true;

    const job = await move([id], hub2Id);

    expect(job.items[0]).toMatchObject({ account_id: id, result: 'error' });
    expect(job.items[0]!.error).toContain('From không phải địa chỉ alias');
    expect(google.membersOf(CHI)).toEqual([HUB2]);
    expect(await isSendBlocked(pool, id)).toBe(true);
  });

  it('SPEC-2/AC-59 lệnh chuyển 5 alias đã hoàn tất, chạy lại cùng lệnh: không thay đổi nào, từng mục là đã xong', async () => {
    const ids: string[] = [];
    for (let index = 0; index < 5; index += 1) ids.push(await seedAlias(testAddress(`five${index}`)));
    const first = await move(ids, hub2Id);
    expect(first.items.map((item) => item.result)).toEqual(['done', 'done', 'done', 'done', 'done']);
    const before = (await pool.query('SELECT id, state, hub_id FROM account ORDER BY id')).rows;
    google.calls.length = 0;

    const again = await move(ids, hub2Id);

    expect(again.items.map((item) => [item.account_id, item.result])).toEqual(ids.map((id) => [id, 'done']));
    expect(writes()).toEqual([]);
    expect((await pool.query('SELECT id, state, hub_id FROM account ORDER BY id')).rows).toEqual(before);
    expect(await reservations()).toEqual([]);
  });

  it('SPEC-2/AC-96 "an" ở clean-up pending, chuyển sang hub-2: bị từ chối, không đổi gì', async () => {
    const id = await seedAlias(AN, 'cleanup_pending');

    const response = await post('/api/admin/moves', { account_ids: [id], target_hub_id: hub2Id });

    expect(response.status).toBe(409);
    expect(await accountRow(id)).toMatchObject({ hub_id: hub1Id, state: 'cleanup_pending' });
    expect(await reservations()).toEqual([]);
    expect(await jobCount()).toBe(0);
    expect(writes()).toEqual([]);
    expect(google.membersOf(AN)).toEqual([HUB1]);
  });
});
