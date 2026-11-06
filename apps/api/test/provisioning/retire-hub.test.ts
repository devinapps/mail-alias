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
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { type ReadBackClock } from '../../src/google/read-back';
import { AddressLock } from '../../src/provisioning/address-lock';
import { AdminJobRepository } from '../../src/provisioning/admin-job.repository';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { JobsController } from '../../src/provisioning/jobs.controller';
import { InMemoryCopyPort } from '../../src/provisioning/move/copy.port';
import { RetirePlanService } from '../../src/provisioning/retire/retire-plan.service';
import { RetireRunner } from '../../src/provisioning/retire/retire-runner';
import { RetireController } from '../../src/provisioning/retire/retire.controller';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { GROUP_SETTINGS, GroupStep, type ProvisioningStep } from '../../src/provisioning/steps/group.step';
import { SendAsStep } from '../../src/provisioning/steps/send-as.step';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-43, DSN-1/API-44, API-45, RZ-42: retire hub trên AppModule thật + Postgres thật; Google giả (HTTP thật), đồng hồ giả lập.
// Thư thử của lần chuyển đã có test ở move-alias.test.ts (TK-39); ở đây hai bước thử luôn đạt.
const PASSWORD = 'Aa1!aaaa';
const HUB5 = testAddress('hub5');
const HUBA = testAddress('huba');
const HUBB = testAddress('hubb');

const google = new FakeGoogle();
const copy = new InMemoryCopyPort();
const clock = new FakeClock();
const timer: ReadBackClock = { now: clock.now, sleep: async (ms) => clock.advance(ms) };
const tokens = { getAccessToken: async (request: { mailbox: string }): Promise<string> => `token-${request.mailbox}` };
const passing = (name: string): ProvisioningStep => ({ name, run: async () => ({ step: name, status: 'done', firstCallAt: clock.now() }) });

// ProvisioningModule chưa nối các lớp retire (provisioning.module.ts nằm ngoài Files của TK-43): test cấp bản dựng từ chính các lớp thật.
@Global()
@Module({
  imports: [AuditModule],
  controllers: [RetireController, JobsController],
  providers: [
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: google.baseUrl }) },
    { provide: AdminJobRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new AdminJobRepository(pool) },
    {
      provide: RetirePlanService,
      inject: [PG_POOL, DirectoryClient],
      useFactory: (pool: Pool, directory: DirectoryClient) => new RetirePlanService({ pool, hubs: new HubRepository(pool), loads: new HubLoadReader(directory) }),
    },
    {
      provide: RetireRunner,
      inject: [PG_POOL, DirectoryClient, GmailSendAsClient, AdminJobRepository],
      useFactory: (pool: Pool, directory: DirectoryClient, sendAs: GmailSendAsClient, jobs: AdminJobRepository) => {
        const hubs = new HubRepository(pool);
        return new RetireRunner({
          pool,
          addressLock: new AddressLock(pool),
          slots: new SlotReservationService(pool, hubs, new HubLoadReader(directory)),
          sessions: new SessionRepository(pool),
          directory,
          group: new GroupStep(directory, new DirectoryConflictChecker(directory)),
          sendAs: new SendAsStep(sendAs),
          inbound: passing('probe_inbound'),
          outbound: passing('probe_outbound'),
          copy,
          jobs,
          clock: timer,
        });
      },
    },
  ],
  exports: [DirectoryClient, GmailSendAsClient, AdminJobRepository, RetirePlanService, RetireRunner],
})
class RetireTestModule {}

interface JobBody {
  status: string;
  items: { account_id: string; result: string; error: string | null }[];
}
interface PreviewBody {
  items: { account_id: string; proposed_hub_id: string }[];
  free_total: number;
  ok: boolean;
}

const WRITE_OPERATIONS = ['groups.insert', 'groups.delete', 'members.insert', 'members.delete', 'groupssettings.update', 'sendAs.create', 'sendAs.delete', 'users.aliases.insert', 'users.aliases.delete'];

describe('retire hub (PLAN-3/TK-43)', () => {
  let harness: Harness;
  let pool: Pool;
  let hub5Id: string;
  let cookie: string;

  beforeAll(async () => {
    await google.start();
    harness = await startHarness([RetireTestModule]);
    pool = harness.pool;
    // Bảng kết quả job (0044) không nằm trong nhóm migration của harness: áp riêng trên DB của harness.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0044_admin_job.sql'), 'utf8'));
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    cookie = await login(admin.address);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await google.stop();
  });
  beforeEach(async () => {
    google.reset();
    copy.reset();
    for (const hub of [HUB5, HUBA, HUBB]) {
      google.addUser(hub);
      google.addMailbox(hub, { token: `token-${hub}` });
    }
    for (const table of ['admin_job', 'provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    hub5Id = await seedHub(pool, { address: HUB5, capacity: 30 });
  });

  async function login(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  const post = (path: string, body: unknown) =>
    fetch(`${harness.baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

  // Hub có `used` địa chỉ trong tải Google (group có hub là thành viên).
  const seedTarget = async (address: string, used: number): Promise<string> => {
    for (let index = 0; index < used; index += 1) google.addGroup(testAddress(`${address.split('@')[0]}g${index}`), { members: [address] });
    return seedHub(pool, { address, capacity: 30 });
  };
  const seedAlias = async (local: string, state = 'enabled'): Promise<string> => {
    const address = testAddress(local);
    const { account } = await seedAccount(pool, { address, state: state as never, hubId: hub5Id });
    google.addGroup(address, { members: [HUB5], settings: { ...GROUP_SETTINGS } });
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
  const hub5 = async () => (await pool.query<{ state: string; retiring: boolean }>('SELECT state, retiring FROM hub WHERE id = $1', [hub5Id])).rows[0];
  const jobCount = async () => Number((await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM admin_job')).rows[0]!.n);
  const writes = () => google.calls.filter((call) => WRITE_OPERATIONS.includes(call.operation));
  const assignmentsOf = (preview: PreviewBody) => preview.items.map((item) => ({ account_id: item.account_id, target_hub_id: item.proposed_hub_id }));

  it('SPEC-2/AC-60 hub-5 enabled có 3 alias, các hub khác còn tổng 10 chỗ: chạy thử liệt kê 3 lần chuyển, retire xong hub-5 disabled, không alias hay phiên nào trỏ tới hub-5', async () => {
    const hubA = await seedTarget(HUBA, 25);
    const hubB = await seedTarget(HUBB, 25);
    const ids = [await seedAlias('r1'), await seedAlias('r2'), await seedAlias('r3')];
    await login(testAddress('r1'));

    const preview = await post(`/api/admin/hubs/${hub5Id}/retire/preview`, {});
    expect(preview.status).toBe(200);
    const plan = (await preview.json()) as PreviewBody;
    expect(plan.items.map((item) => item.account_id)).toEqual(ids);
    expect(plan.items.every((item) => [hubA, hubB].includes(item.proposed_hub_id))).toBe(true);
    expect(plan.free_total).toBe(10);
    expect(plan.ok).toBe(true);
    expect(writes()).toEqual([]);
    expect(await hub5()).toEqual({ state: 'enabled', retiring: false });
    expect(await jobCount()).toBe(0);

    const started = await post(`/api/admin/hubs/${hub5Id}/retire`, { assignments: assignmentsOf(plan) });
    expect(started.status).toBe(202);
    const job = await waitForJob(((await started.json()) as { job_id: string }).job_id);

    expect(job.items.map((item) => item.result)).toEqual(['done', 'done', 'done']);
    const left = await pool.query('SELECT id FROM account WHERE hub_id = $1', [hub5Id]);
    expect(left.rowCount).toBe(0);
    const sessions = await pool.query('SELECT s.account_id FROM session s JOIN account a ON a.id = s.account_id WHERE a.id = ANY($1::uuid[])', [ids]);
    expect(sessions.rowCount).toBe(0);
    expect((await hub5())!.state).toBe('disabled');
  });

  it('SPEC-2/AC-117 hub-5 có 2 alias enabled, hub-A 10/30, hub-B 25/30: chạy thử đề xuất hub-A cho từng alias, không đổi gì', async () => {
    const hubA = await seedTarget(HUBA, 10);
    await seedTarget(HUBB, 25);
    const ids = [await seedAlias('p1'), await seedAlias('p2')];

    const preview = await post(`/api/admin/hubs/${hub5Id}/retire/preview`, {});

    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual({
      items: [
        { account_id: ids[0], proposed_hub_id: hubA },
        { account_id: ids[1], proposed_hub_id: hubA },
      ],
      free_total: 25,
      ok: true,
    });
    expect(writes()).toEqual([]);
    expect(await hub5()).toEqual({ state: 'enabled', retiring: false });
    expect(await jobCount()).toBe(0);
  });

  it('SPEC-2/AC-118 hub-5 có 3 alias, các hub khác còn tổng 2 chỗ: từ chối toàn bộ trước khi ghi, hub-5 vẫn enabled', async () => {
    const hubA = await seedTarget(HUBA, 28);
    const ids = [await seedAlias('c1'), await seedAlias('c2'), await seedAlias('c3')];

    const preview = await post(`/api/admin/hubs/${hub5Id}/retire/preview`, {});
    const started = await post(`/api/admin/hubs/${hub5Id}/retire`, { assignments: ids.map((id) => ({ account_id: id, target_hub_id: hubA })) });

    expect(preview.status).toBe(409);
    expect(started.status).toBe(409);
    expect(((await started.json()) as { details: unknown }).details).toEqual({ free_total: 2, requested: 3 });
    expect(writes()).toEqual([]);
    expect(await jobCount()).toBe(0);
    expect(await hub5()).toEqual({ state: 'enabled', retiring: false });
    expect((await pool.query('SELECT id FROM account WHERE hub_id = $1', [hub5Id])).rowCount).toBe(3);
  });

  it('SPEC-2/AC-119 hub-5 có 1 alias enabled và 1 alias setup incomplete: từ chối, hub-5 vẫn enabled; xóa alias setup incomplete thì retire được', async () => {
    const hubA = await seedTarget(HUBA, 0);
    const ready = await seedAlias('e1');
    const pending = await seedAlias('e2', 'setup_incomplete');

    const preview = await post(`/api/admin/hubs/${hub5Id}/retire/preview`, {});
    const refused = await post(`/api/admin/hubs/${hub5Id}/retire`, {
      assignments: [ready, pending].map((id) => ({ account_id: id, target_hub_id: hubA })),
    });

    expect(preview.status).toBe(409);
    expect(refused.status).toBe(409);
    expect(writes()).toEqual([]);
    expect(await jobCount()).toBe(0);
    expect(await hub5()).toEqual({ state: 'enabled', retiring: false });

    await pool.query('DELETE FROM account WHERE id = $1', [pending]);
    const plan = (await (await post(`/api/admin/hubs/${hub5Id}/retire/preview`, {})).json()) as PreviewBody;
    const started = await post(`/api/admin/hubs/${hub5Id}/retire`, { assignments: assignmentsOf(plan) });
    expect(started.status).toBe(202);
    const job = await waitForJob(((await started.json()) as { job_id: string }).job_id);
    expect(job.items).toMatchObject([{ account_id: ready, result: 'done' }]);
    expect((await hub5())!.state).toBe('disabled');
  });
});
