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
import { HubRepository, type HubRow } from '../../src/provisioning/hub.repository';
import { JobsController } from '../../src/provisioning/jobs.controller';
import { InMemoryCopyPort } from '../../src/provisioning/move/copy.port';
import { MoveRunner, type MoveRunnerDeps } from '../../src/provisioning/move/move-runner';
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

// PLAN-3/TK-44, DSN-1/RZ-42, RZ-25: retire hub lỗi giữa chừng, chạy lại, và hub đích đầy. AppModule thật + Postgres thật; Google giả (HTTP thật).
const PASSWORD = 'Aa1!aaaa';
const HUB5 = testAddress('hub5');
const HUBA = testAddress('huba');
const HUB2 = testAddress('hub2');

const google = new FakeGoogle();
const copy = new InMemoryCopyPort();
const clock = new FakeClock();
const timer: ReadBackClock = { now: clock.now, sleep: async (ms) => clock.advance(ms) };
const tokens = { getAccessToken: async (request: { mailbox: string }): Promise<string> => `token-${request.mailbox}` };
const passing = (name: string): ProvisioningStep => ({ name, run: async () => ({ step: name, status: 'done', firstCallAt: clock.now() }) });

// Địa chỉ trong tập này: bước thêm vào hub khác hub-5 lỗi (không phải xung đột, không thử lại); thêm lại vào hub-5 đạt.
const failOnTarget = new Set<string>();

function runnerDeps(pool: Pool, directory: DirectoryClient, sendAs: GmailSendAsClient, jobs: AdminJobRepository): MoveRunnerDeps {
  const hubs = new HubRepository(pool);
  const group = new GroupStep(directory, new DirectoryConflictChecker(directory));
  const flaky: ProvisioningStep = {
    name: group.name,
    run: async (ctx) =>
      failOnTarget.has(ctx.address) && ctx.hubAddress !== HUB5
        ? { step: group.name, status: 'failed', failure: { kind: 'other', message: 'lỗi giả' } as never, firstCallAt: clock.now() }
        : group.run(ctx),
  };
  return {
    pool,
    addressLock: new AddressLock(pool),
    slots: new SlotReservationService(pool, hubs, new HubLoadReader(directory)),
    sessions: new SessionRepository(pool),
    directory,
    group: flaky,
    sendAs: new SendAsStep(sendAs),
    inbound: passing('probe_inbound'),
    outbound: passing('probe_outbound'),
    copy,
    jobs,
    clock: timer,
  };
}

// ProvisioningModule chưa cấp các lớp retire (SRC-64: chờ bộ chép thật): test cấp bản dựng từ chính các lớp thật.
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
      useFactory: (pool: Pool, directory: DirectoryClient, sendAs: GmailSendAsClient, jobs: AdminJobRepository) => new RetireRunner(runnerDeps(pool, directory, sendAs, jobs)),
    },
    {
      provide: MoveRunner,
      inject: [PG_POOL, DirectoryClient, GmailSendAsClient, AdminJobRepository],
      useFactory: (pool: Pool, directory: DirectoryClient, sendAs: GmailSendAsClient, jobs: AdminJobRepository) => new MoveRunner(runnerDeps(pool, directory, sendAs, jobs)),
    },
  ],
  exports: [DirectoryClient, GmailSendAsClient, AdminJobRepository, RetirePlanService, RetireRunner, MoveRunner],
})
class RetireFailureTestModule {}

interface JobBody {
  status: string;
  items: { account_id: string; result: string; error: string | null }[];
}
interface PreviewBody {
  items: { account_id: string; proposed_hub_id: string }[];
}

const WRITE_OPERATIONS = ['groups.insert', 'groups.delete', 'members.insert', 'members.delete', 'groupssettings.update', 'sendAs.create', 'sendAs.delete', 'users.aliases.insert', 'users.aliases.delete'];

describe('retire hub lỗi giữa chừng và chạy lại (PLAN-3/TK-44)', () => {
  let harness: Harness;
  let pool: Pool;
  let hub5Id: string;
  let cookie: string;

  beforeAll(async () => {
    await google.start();
    harness = await startHarness([RetireFailureTestModule]);
    pool = harness.pool;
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
    failOnTarget.clear();
    for (const hub of [HUB5, HUBA, HUB2]) {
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

  const seedTarget = async (address: string, used: number, capacity = 30): Promise<string> => {
    for (let index = 0; index < used; index += 1) google.addGroup(testAddress(`${address.split('@')[0]}g${index}`), { members: [address] });
    return seedHub(pool, { address, capacity });
  };
  const seedAlias = async (local: string): Promise<string> => {
    const address = testAddress(local);
    const { account } = await seedAccount(pool, { address, state: 'enabled', hubId: hub5Id });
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
  const retire = async (): Promise<JobBody> => {
    const plan = (await (await post(`/api/admin/hubs/${hub5Id}/retire/preview`, {})).json()) as PreviewBody;
    const started = await post(`/api/admin/hubs/${hub5Id}/retire`, { assignments: plan.items.map((item) => ({ account_id: item.account_id, target_hub_id: item.proposed_hub_id })) });
    expect(started.status).toBe(202);
    return waitForJob(((await started.json()) as { job_id: string }).job_id);
  };
  const hubOf = async (accountId: string) => (await pool.query<{ hub_id: string }>('SELECT hub_id FROM account WHERE id = $1', [accountId])).rows[0]!.hub_id;
  const hub5 = async () => (await pool.query<{ state: string; retiring: boolean }>('SELECT state, retiring FROM hub WHERE id = $1', [hub5Id])).rows[0];
  const writes = () => google.calls.filter((call) => WRITE_OPERATIONS.includes(call.operation));
  const hubRow = async (id: string) => (await pool.query<HubRow>('SELECT id, address, state, retiring, capacity, stored_load, unreachable_since FROM hub WHERE id = $1', [id])).rows[0]!;

  it('SPEC-2/AC-153 hub-5 có 3 alias, lần chuyển alias 2 lỗi và được thêm lại vào hub-5: alias 1, 3 ở hub mới; hub-5 enabled + retiring, không trong ô chọn, tạo alias mới bị từ chối; danh sách lỗi gồm alias 2', async () => {
    const hubA = await seedTarget(HUBA, 20);
    const ids = [await seedAlias('f1'), await seedAlias('f2'), await seedAlias('f3')];
    failOnTarget.add(testAddress('f2'));

    const job = await retire();

    expect(await hubOf(ids[0]!)).toBe(hubA);
    expect(await hubOf(ids[2]!)).toBe(hubA);
    expect(await hubOf(ids[1]!)).toBe(hub5Id);
    expect(await hub5()).toEqual({ state: 'enabled', retiring: true });
    const selectable = (await (await fetch(`${harness.baseUrl}/api/admin/hubs/selectable`, { headers: { cookie } })).json()) as { items: { id: string }[] };
    expect(selectable.items.map((item) => item.id)).not.toContain(hub5Id);
    const slots = harness.app.get(SlotReservationService, { strict: false });
    await expect(slots.reserve({ address: testAddress('new1'), hubId: hub5Id, createAccount: async () => 'x' })).rejects.toMatchObject({ code: 'HUB_UNAVAILABLE' });
    expect(job.items.filter((item) => item.result === 'error').map((item) => item.account_id)).toEqual([ids[1]]);
  });

  it('SPEC-2/AC-154 hub-5 sau AC-153, chạy lại retire và lần chuyển alias 2 đạt: alias 1, 3 không bị chuyển lại, alias 2 ở hub mới, hub-5 disabled', async () => {
    const hubA = await seedTarget(HUBA, 20);
    const ids = [await seedAlias('g1'), await seedAlias('g2'), await seedAlias('g3')];
    failOnTarget.add(testAddress('g2'));
    await retire();
    failOnTarget.clear();
    google.calls.length = 0;

    const job = await retire();

    expect(job.items.map((item) => item.account_id)).toEqual([ids[1]]);
    expect(job.items[0]!.result).toBe('done');
    for (const id of ids) expect(await hubOf(id)).toBe(hubA);
    const touched = writes().map((call) => JSON.stringify(call));
    expect(touched.some((call) => call.includes(testAddress('g1')) || call.includes(testAddress('g3')))).toBe(false);
    expect(await hub5()).toEqual({ state: 'disabled', retiring: false });
  });

  it('SPEC-2/AC-145 hub-2 sức chứa 30 với tải 30: retire hub khác và chuyển alias đưa alias vào hub-2 bị từ chối cho alias đó, không ghi gì, kết quả nêu hub-2 đầy', async () => {
    await seedTarget(HUBA, 0);
    const hub2 = await seedTarget(HUB2, 30);
    const id = await seedAlias('h1');

    // Retire hub-5 với lệnh đưa alias vào hub-2: từ chối trước khi ghi, nêu hub-2.
    const refused = await post(`/api/admin/hubs/${hub5Id}/retire`, { assignments: [{ account_id: id, target_hub_id: hub2 }] });
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { details: unknown }).details).toMatchObject({ target_hub_id: hub2, free_on_target: 0 });
    expect(await hub5()).toEqual({ state: 'enabled', retiring: false });

    // Hub-2 đầy sau lúc kiểm lệnh: từng alias vẫn bị từ chối khi chạy (retire và chuyển alias).
    const target = await hubRow(hub2);
    const jobs = harness.app.get(AdminJobRepository, { strict: false });
    const retireJob = await jobs.create('move', hub5Id, [id]);
    await harness.app.get(RetireRunner, { strict: false }).run(retireJob, hub5Id, [{ account_id: id, target }]);
    const moveJob = await jobs.create('move', hub2, [id]);
    await harness.app.get(MoveRunner, { strict: false }).run(moveJob, [id], target);

    for (const jobId of [retireJob, moveJob]) {
      const job = await waitForJob(jobId);
      expect(job.items).toMatchObject([{ account_id: id, result: 'error', error: 'HUB_FULL' }]);
    }
    expect(writes()).toEqual([]);
    expect(await hubOf(id)).toBe(hub5Id);
    expect((await pool.query('SELECT 1 FROM slot_reservation')).rowCount).toBe(0);
    expect(await hub5()).toEqual({ state: 'enabled', retiring: false });
  });
});
