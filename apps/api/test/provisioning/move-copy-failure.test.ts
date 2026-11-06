import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionRepository } from '../../src/auth/session.repository';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { DirectoryClient } from '../../src/google/directory.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { type ReadBackClock } from '../../src/google/read-back';
import { AddressLock } from '../../src/provisioning/address-lock';
import { AdminJobRepository } from '../../src/provisioning/admin-job.repository';
import { DirectoryConflictChecker } from '../../src/provisioning/directory-conflict.checker';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository, type HubRow } from '../../src/provisioning/hub.repository';
import type { CopyPort, CopyRequest } from '../../src/provisioning/move/copy.port';
import { MoveRunner } from '../../src/provisioning/move/move-runner';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { GROUP_SETTINGS, GroupStep, type ProvisioningStep, type StepResult } from '../../src/provisioning/steps/group.step';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-42, DSN-1/RZ-40: chép dữ liệu lỗi sau khi hub đích đã giữ địa chỉ. Postgres thật, Google giả qua HTTP thật, đồng hồ giả lập.
const HUB1 = testAddress('hub1');
const HUB2 = testAddress('hub2');
const CHI = testAddress('chi');

const google = new FakeGoogle();
const clock = new FakeClock();
const timer: ReadBackClock = { now: clock.now, sleep: async (ms) => clock.advance(ms) };
const ok: ProvisioningStep = { name: 'ok', run: async (ctx): Promise<StepResult> => ({ step: 'ok', status: 'done', firstCallAt: ctx.clock.now() }) };

describe('chuyển hub: chép dữ liệu lỗi sau khi hub đích giữ địa chỉ (PLAN-3/TK-42)', () => {
  let harness: Harness;
  let pool: Pool;
  let directory: DirectoryClient;
  let slots: SlotReservationService;
  let hub1Id: string;
  let hub2: HubRow;
  const alerts = { send: vi.fn(async () => true) };
  const groupCalls: string[] = [];
  const copyCalls: CopyRequest[] = [];

  beforeAll(async () => {
    await google.start();
    directory = new DirectoryClient({ getAccessToken: async () => 'test-token' }, { directoryAdmin: testAddress('dir-admin'), baseUrl: google.baseUrl, groupsSettingsBaseUrl: google.baseUrl });
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0044_admin_job.sql'), 'utf8'));
    slots = new SlotReservationService(pool, new HubRepository(pool), new HubLoadReader(directory));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await google.stop();
  });
  beforeEach(async () => {
    google.reset();
    alerts.send.mockClear();
    groupCalls.length = 0;
    copyCalls.length = 0;
    for (const table of ['admin_job', 'provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    for (const hub of [HUB1, HUB2]) google.addUser(hub);
    hub1Id = await seedHub(pool, { address: HUB1, capacity: 30 });
    const hub2Id = await seedHub(pool, { address: HUB2, capacity: 30 });
    hub2 = (await new HubRepository(pool).listAll()).find((row) => row.id === hub2Id)!;
  });

  it('SPEC-2/AC-152 chuyển "chi@inapps.net" sang hub-2 có 3 thư, 1 sự kiện và 2 file; hub-2 đã giữ địa chỉ; chép 2 file lỗi ở lần đầu và lần tự thử lại: ở lại hub-2, trỏ hub-2, không thêm lại hub-1, đã tự thử lại, kết quả và cảnh báo liệt kê 2 file', async () => {
    const { account } = await seedAccount(pool, { address: CHI, state: 'enabled', hubId: hub1Id });
    google.addGroup(CHI, { members: [HUB1], settings: { ...GROUP_SETTINGS } });
    const data = { mail: ['thu-1', 'thu-2', 'thu-3'], events: ['su-kien-1'], files: ['file-1', 'file-2'] };
    // Chép thư và sự kiện đạt, 2 file lỗi ở mọi lần.
    const copy: CopyPort = {
      copy: async (request) => {
        copyCalls.push(request);
        return { uncopied: data.files };
      },
    };
    const real = new GroupStep(directory, new DirectoryConflictChecker(directory));
    const group: ProvisioningStep = {
      name: 'group',
      run: async (ctx) => {
        groupCalls.push(ctx.hubAddress);
        return real.run(ctx);
      },
    };
    const jobs = new AdminJobRepository(pool);
    const runner = new MoveRunner({ pool, addressLock: new AddressLock(pool), slots, sessions: new SessionRepository(pool), directory, group, sendAs: ok, inbound: ok, outbound: ok, copy, jobs, clock: timer, alerts });
    const jobId = await jobs.create('move', hub2.id, [account.id]);

    await runner.run(jobId, [account.id], hub2);

    const members = await directory.listMembers(GOOGLE_FLOW.hub, CHI);
    expect(members.map((m) => m.email)).toEqual([HUB2]);
    expect((await pool.query<{ hub_id: string }>('SELECT hub_id FROM account WHERE id = $1', [account.id])).rows[0]!.hub_id).toBe(hub2.id);
    expect(groupCalls).not.toContain(HUB1);
    expect(copyCalls.length).toBe(2);
    const item = (await pool.query<{ result: string; uncopied: string[] }>('SELECT * FROM admin_job_item WHERE job_id = $1', [jobId])).rows[0]!;
    expect(item.uncopied).toEqual(['file-1', 'file-2']);
    expect(alerts.send).toHaveBeenCalledTimes(1);
    const alert = (alerts.send.mock.calls[0] as unknown as [{ subject: string; text: string }])[0];
    expect(alert.text).toContain('file-1');
    expect(alert.text).toContain('file-2');
    expect((await pool.query('SELECT 1 FROM slot_reservation WHERE account_id = $1', [account.id])).rowCount).toBe(0);
  });
});
