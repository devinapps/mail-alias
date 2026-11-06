import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/common/errors/error-codes';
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
import { InMemoryCopyPort } from '../../src/provisioning/move/copy.port';
import { MoveRunner, isSendBlocked } from '../../src/provisioning/move/move-runner';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { GROUP_SETTINGS, GroupStep, type ProvisioningStep, type StepResult } from '../../src/provisioning/steps/group.step';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-41, DSN-1/RZ-40: đường lỗi bước thêm vào hub đích của lần chuyển. Postgres thật, Google giả qua HTTP thật, đồng hồ giả lập.
const HUB1 = testAddress('hub1');
const HUB2 = testAddress('hub2');
const CHI = testAddress('chi');
const EM = testAddress('em');

const google = new FakeGoogle();
const clock = new FakeClock();
const timer: ReadBackClock = { now: clock.now, sleep: async (ms) => clock.advance(ms) };
const ok: ProvisioningStep = { name: 'ok', run: async (ctx): Promise<StepResult> => ({ step: 'ok', status: 'done', firstCallAt: ctx.clock.now() }) };

describe('chuyển hub: bước thêm vào hub đích lỗi (PLAN-3/TK-41)', () => {
  let harness: Harness;
  let pool: Pool;
  let directory: DirectoryClient;
  let slots: SlotReservationService;
  let hub1Id: string;
  let hub2: HubRow;
  const alerts = { send: vi.fn(async () => true) };
  // Lỗi ở hub đích kéo dài suốt 10 phút (xung đột không tra ra bên giữ: hub cũ chưa nhả), thêm lại hub cũ lỗi khi cờ này bật.
  let readdFails = false;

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
    readdFails = false;
    for (const table of ['admin_job', 'provisioning_step', 'slot_reservation']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
    for (const hub of [HUB1, HUB2]) google.addUser(hub);
    hub1Id = await seedHub(pool, { address: HUB1, capacity: 30 });
    const hub2Id = await seedHub(pool, { address: HUB2, capacity: 30 });
    hub2 = (await new HubRepository(pool).listAll()).find((row) => row.id === hub2Id)!;
  });

  const runner = (): MoveRunner => {
    const real = new GroupStep(directory, new DirectoryConflictChecker(directory));
    const group: ProvisioningStep = {
      name: 'group',
      run: async (ctx): Promise<StepResult> => {
        const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
        if (ctx.hubAddress === HUB2) return { step: 'group', status: 'failed', firstCallAt, failure: { kind: 'conflict', message: 'Bước "group" xung đột: không xác định được bên đang giữ địa chỉ' } };
        if (readdFails) return { step: 'group', status: 'failed', firstCallAt, failure: { kind: 'google_error', message: 'Bước "group" lỗi Google 500', googleStatus: 500 } };
        return real.run(ctx);
      },
    };
    const jobs = new AdminJobRepository(pool);
    return new MoveRunner({ pool, addressLock: new AddressLock(pool), slots, sessions: new SessionRepository(pool), directory, group, sendAs: ok, inbound: ok, outbound: ok, copy: new InMemoryCopyPort(), jobs, clock: timer, alerts });
  };

  const seedAlias = async (address: string, state: 'enabled' | 'disabled'): Promise<string> => {
    const { account } = await seedAccount(pool, { address, state, hubId: hub1Id });
    google.addGroup(address, { members: [HUB1], settings: { ...GROUP_SETTINGS } });
    return account.id;
  };
  const move = async (accountId: string): Promise<{ result: string; error: string | null }> => {
    const jobs = new AdminJobRepository(pool);
    const jobId = await jobs.create('move', hub2.id, [accountId]);
    await runner().run(jobId, [accountId], hub2);
    return (await pool.query<{ result: string; error: string | null }>('SELECT result, error FROM admin_job_item WHERE job_id = $1', [jobId])).rows[0]!;
  };
  const account = async (id: string) =>
    (await pool.query<{ state: string; hub_id: string; disabled_before_move: boolean }>('SELECT state, hub_id, disabled_before_move FROM account WHERE id = $1', [id])).rows[0]!;
  const reservations = async (id: string) => (await pool.query<{ kind: string; hub_id: string }>('SELECT kind, hub_id FROM slot_reservation WHERE account_id = $1 ORDER BY kind', [id])).rows;
  const oldHubHolds = async (address: string): Promise<boolean> => (await directory.listMembers(GOOGLE_FLOW.hub, address).catch(() => [])).some((m) => m.email === HUB1);

  it('SPEC-2/AC-121 "chi@inapps.net" enabled trên hub-1, thêm vào hub-2 lỗi suốt 10 phút, thêm lại hub-1 đạt: hub-1 giữ địa chỉ, tài khoản trỏ hub-1, alias enabled, kết quả nêu lỗi bước thêm vào hub-2', async () => {
    const id = await seedAlias(CHI, 'enabled');
    const start = clock.now();

    const item = await move(id);

    expect(clock.now() - start).toBeGreaterThanOrEqual(600_000);
    expect(await oldHubHolds(CHI)).toBe(true);
    expect(await account(id)).toMatchObject({ state: 'enabled', hub_id: hub1Id });
    expect(item.result).toBe('error');
    expect(item.error).toContain(`Thêm vào ${HUB2}`);
    expect(await reservations(id)).toEqual([]);
    expect(alerts.send).not.toHaveBeenCalled();
  });

  it('SPEC-2/AC-134 thêm vào hub-2 lỗi, thêm lại hub-1 đạt: alias gửi được (không còn chặn gửi), thư đến tới hub-1 (group có hub-1), admin thấy lỗi trong kết quả', async () => {
    const id = await seedAlias(CHI, 'enabled');

    const item = await move(id);

    expect(await isSendBlocked(pool, id)).toBe(false);
    expect(await oldHubHolds(CHI)).toBe(true);
    expect((await account(id)).hub_id).toBe(hub1Id);
    expect(item.error).toContain(`Thêm vào ${HUB2}`);
  });

  it('SPEC-2/AC-122 hub-2 25/30, thêm vào hub-2 lỗi và thêm lại hub-1 cũng lỗi: setup incomplete, trỏ hub-1, chỗ ở hub-2 được nhả (25/30, nhận lại 5), cảnh báo vận hành, kết quả nêu cả hai lỗi', async () => {
    for (let index = 0; index < 25; index += 1) google.addGroup(testAddress(`hub2-x${index}`), { members: [HUB2] });
    const id = await seedAlias(CHI, 'enabled');
    readdFails = true;

    const item = await move(id);

    expect(await account(id)).toMatchObject({ state: 'setup_incomplete', hub_id: hub1Id, disabled_before_move: false });
    expect(await reservations(id)).toEqual([{ kind: 'create', hub_id: hub1Id }]);
    expect(alerts.send).toHaveBeenCalledTimes(1);
    expect(item.result).toBe('error');
    expect(item.error).toContain(`Thêm vào ${HUB2}`);
    expect(item.error).toContain(`Thêm lại vào ${HUB1}`);
    // Hub-2 còn 25/30: nhận lại được đúng 5 alias; alias thứ 6 bị từ chối (chỗ cuối do lần giữ chỗ đang chạy chiếm, SPEC-2/AC-103).
    const others: string[] = [];
    for (let index = 0; index < 6; index += 1) others.push((await seedAccount(pool, { address: testAddress(`moi${index}`), state: 'setup_incomplete', hubId: hub1Id })).account.id);
    for (const other of others.slice(0, 5)) await slots.reserveExisting({ accountId: other, address: other, hubId: hub2.id, kind: 'create' });
    await expect(slots.reserveExisting({ accountId: others[5]!, address: others[5]!, hubId: hub2.id, kind: 'create' })).rejects.toBeInstanceOf(AppError);
  });

  it('SPEC-2/AC-138 "em@inapps.net" disabled trên hub-1, thêm vào hub-2 và thêm lại hub-1 đều lỗi: setup incomplete, trỏ hub-1, cờ disabled_before_move đặt, cảnh báo vận hành', async () => {
    const id = await seedAlias(EM, 'disabled');
    readdFails = true;

    await move(id);

    expect(await account(id)).toMatchObject({ state: 'setup_incomplete', hub_id: hub1Id, disabled_before_move: true });
    expect(alerts.send).toHaveBeenCalledTimes(1);
  });
});
