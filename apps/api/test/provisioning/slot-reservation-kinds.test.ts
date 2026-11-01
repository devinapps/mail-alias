import 'reflect-metadata';
import { Writable } from 'node:stream';
import { pino } from 'pino';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/common/errors/error-codes';
import { withTransaction, type Tx } from '../../src/db/transaction';
import { DirectoryClient } from '../../src/google/directory.client';
import { SlotReservationSweepJob } from '../../src/jobs/slot-reservation-sweep.job';
import { AddressLock } from '../../src/provisioning/address-lock';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-10, DSN-1/RZ-25 bước 3 và 5: các kind giữ chỗ, gửi lại không tính chỗ của chính account, nhả chỗ và job quét chỗ mồ côi.
// Postgres thật (createTestDatabase qua startHarness), Google là máy chủ giả qua HTTP thật.
const DIRECTORY_ADMIN = testAddress('dir-admin');

describe('giữ chỗ các kind và nhả chỗ (DSN-1/RZ-25)', () => {
  const fake = new FakeGoogle();
  let harness: Harness;
  let pool: Pool;
  let lock: AddressLock;
  let service: SlotReservationService;

  beforeAll(async () => {
    await fake.start();
    const directory = new DirectoryClient({ getAccessToken: async () => 'test-token' }, { directoryAdmin: DIRECTORY_ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    harness = await startHarness();
    pool = harness.pool;
    lock = new AddressLock(pool);
    service = new SlotReservationService(pool, new HubRepository(pool), new HubLoadReader(directory));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('DELETE FROM slot_reservation');
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
  });

  async function addHub(name: string, load: number, fields: Record<string, unknown> = {}): Promise<{ id: string; address: string }> {
    const address = testAddress(name);
    const id = await seedHub(pool, { address, capacity: 30, ...fields });
    fake.addUser(address);
    for (let index = 0; index < load; index += 1) {
      const target = testAddress(`${name}-x${index}`);
      if (index % 2 === 0) fake.addGroup(target, { members: [address] });
      else fake.addUserAlias(address, target);
    }
    return { id, address };
  }
  const seedOn = async (hubId: string, local: string, state: 'enabled' | 'setup_incomplete' | 'disabled' = 'setup_incomplete'): Promise<{ id: string; address: string }> => {
    const { account } = await seedAccount(pool, { address: testAddress(local), state, hubId });
    return { id: account.id, address: account.address };
  };
  const hold = (hubId: string, accountId: string, kind: string) => pool.query('INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, $3)', [hubId, accountId, kind]);
  const kinds = async (accountId: string): Promise<string[]> => (await pool.query<{ kind: string }>('SELECT kind FROM slot_reservation WHERE account_id = $1 ORDER BY kind', [accountId])).rows.map((row) => row.kind);
  const total = async (): Promise<number> => (await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM slot_reservation')).rows[0]!.n;
  const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  };
  const createAccount =
    (address: string) =>
    async (tx: Tx, hubId: string): Promise<string> => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO account (address, display_name, role, state, password_hash, password_version, hub_id)
         VALUES ($1, 'Ten Hien Thi', 'alias', 'setup_incomplete', 'x', 1, $2) RETURNING id`,
        [address, hubId],
      );
      return rows[0]!.id;
    };

  it('SPEC-2/AC-143 hub-1 30/30 gồm group dở dang của alias đang setup incomplete: gửi lại không bị từ chối hub đầy, không có group thứ hai, tải vẫn 30', async () => {
    const hub1 = await addHub('hub-1', 29);
    const giang = await seedOn(hub1.id, 'giang');
    fake.addGroup(giang.address, { members: [hub1.address] });
    await hold(hub1.id, giang.id, 'create');

    await lock.run(giang.address, () => service.reserveExisting({ accountId: giang.id, address: giang.address, hubId: hub1.id, kind: 'create' }));
    // Gửi lại lần nữa: vẫn một dòng.
    await lock.run(giang.address, () => service.reserveExisting({ accountId: giang.id, address: giang.address, hubId: hub1.id, kind: 'create' }));

    expect(await kinds(giang.id)).toEqual(['create']);
    expect(await total()).toBe(1);
    const load = await new HubLoadReader(new DirectoryClient({ getAccessToken: async () => 'test-token' }, { directoryAdmin: DIRECTORY_ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl })).read(hub1.address);
    expect(load.count).toBe(30);
  });

  it('SPEC-2/AC-143 gửi lại vẫn đếm chỗ của account khác: hub 30/30 mà chỗ cuối thuộc account khác đang chạy thì "đang xử lý"', async () => {
    const hub1 = await addHub('hub-1', 29);
    const giang = await seedOn(hub1.id, 'giang');
    const other = await seedOn(hub1.id, 'khac');
    await hold(hub1.id, other.id, 'migrate');
    await hold(hub1.id, giang.id, 'create');

    const error = await rejection(lock.run(giang.address, () => service.reserveExisting({ accountId: giang.id, address: giang.address, hubId: hub1.id, kind: 'create' })));

    expect(error.code).toBe('PROCESSING');
  });

  it('SPEC-2/AC-149 chi đã bị xóa khỏi hub-1 (tải Google 29), còn move_source của chi: tạo alias mới bị từ chối hub đầy, không tài khoản mới, không group, chỗ move_source vẫn giữ', async () => {
    const hub1 = await addHub('hub-1', 29);
    const chi = await seedOn(hub1.id, 'chi', 'enabled');
    await hold(hub1.id, chi.id, 'move_source');
    const address = testAddress('moi');

    const error = await rejection(lock.run(address, () => service.reserve({ address, hubId: hub1.id, createAccount: createAccount(address) })));

    expect(error.code).toBe('HUB_FULL');
    expect(error.details).toEqual({ load: 30, capacity: 30 });
    expect((await pool.query('SELECT 1 FROM account WHERE address = $1', [address])).rowCount).toBe(0);
    expect(fake.hasGroup(address)).toBe(false);
    expect(await kinds(chi.id)).toEqual(['move_source']);
  });

  it('SPEC-2/AC-149 chi còn trong tải Google của hub-1 (29): move_source không cộng lần hai, tạo alias mới thành công', async () => {
    const hub1 = await addHub('hub-1', 28);
    const chi = await seedOn(hub1.id, 'chi', 'enabled');
    fake.addGroup(chi.address, { members: [hub1.address] });
    await hold(hub1.id, chi.id, 'move_source');
    const address = testAddress('moi');

    const result = await lock.run(address, () => service.reserve({ address, hubId: hub1.id, createAccount: createAccount(address) }));

    expect(result.hubId).toBe(hub1.id);
    expect(await total()).toBe(2);
  });

  it('SPEC-2/AC-143 nhả chỗ cùng giao dịch hoàn tất: create, convert, migrate bị xóa, move_target và move_source giữ nguyên; giao dịch lỗi thì chỗ vẫn còn', async () => {
    const hub1 = await addHub('hub-1', 0);
    const account = await seedOn(hub1.id, 'a');
    for (const kind of ['create', 'convert', 'migrate', 'move_target', 'move_source']) await hold(hub1.id, account.id, kind);

    await expect(
      withTransaction(pool, async (tx) => {
        await service.releaseOnCompletion(tx, account.id);
        throw new Error('rollback');
      }),
    ).rejects.toThrow('rollback');
    expect(await kinds(account.id)).toHaveLength(5);

    await withTransaction(pool, (tx) => service.releaseOnCompletion(tx, account.id));
    expect(await kinds(account.id)).toEqual(['move_target', 'move_source']);
  });

  it('SPEC-2/AC-149 lần chuyển thành công nhả move_target rồi move_source; lần chuyển lỗi xóa move_target và đổi move_source thành create', async () => {
    const hub1 = await addHub('hub-1', 0);
    const hub2 = await addHub('hub-2', 0);
    const ok = await seedOn(hub2.id, 'ok', 'enabled');
    await hold(hub2.id, ok.id, 'move_target');
    await hold(hub1.id, ok.id, 'move_source');
    const failed = await seedOn(hub1.id, 'loi', 'enabled');
    await hold(hub2.id, failed.id, 'move_target');
    await hold(hub1.id, failed.id, 'move_source');

    await withTransaction(pool, (tx) => service.releaseMoveTarget(tx, ok.id));
    expect(await kinds(ok.id)).toEqual(['move_source']);
    await withTransaction(pool, (tx) => service.releaseMoveSource(tx, ok.id));
    expect(await kinds(ok.id)).toEqual([]);

    await withTransaction(pool, (tx) => service.demoteFailedMove(tx, failed.id));
    const rows = (await pool.query<{ kind: string; hub_id: string }>('SELECT kind, hub_id FROM slot_reservation WHERE account_id = $1', [failed.id])).rows;
    expect(rows).toEqual([{ kind: 'create', hub_id: hub1.id }]);
  });

  it('SPEC-2/AC-149 xóa account: mọi chỗ giữ của account bị xóa trong cùng giao dịch', async () => {
    const hub1 = await addHub('hub-1', 0);
    const account = await seedOn(hub1.id, 'a');
    await hold(hub1.id, account.id, 'create');
    await hold(hub1.id, account.id, 'move_source');

    await withTransaction(pool, (tx) => service.releaseAll(tx, account.id));

    expect(await kinds(account.id)).toEqual([]);
  });
});

describe('job quét chỗ mồ côi (DSN-1/RZ-25 bước 5c)', () => {
  let harness: Harness;
  let pool: Pool;
  const logLines: string[] = [];
  const alerts: { subject: string; text: string }[] = [];
  const logger = pino(
    { level: 'info' },
    new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(chunk.toString());
        done();
      },
    }),
  );
  const sender = {
    send: async (content: { subject: string; text: string }): Promise<boolean> => {
      alerts.push(content);
      return true;
    },
  };
  let job: SlotReservationSweepJob;

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    job = new SlotReservationSweepJob(pool, logger, sender);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
  });
  beforeEach(async () => {
    logLines.length = 0;
    alerts.length = 0;
    await pool.query('DELETE FROM slot_reservation');
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
  });

  const reserveAged = async (hubId: string, local: string, state: 'enabled' | 'setup_incomplete' | 'cleanup_pending', kind: string, minutes: number): Promise<{ id: string; address: string }> => {
    const { account } = await seedAccount(pool, { address: testAddress(local), state, hubId });
    await pool.query('INSERT INTO slot_reservation (hub_id, account_id, kind, created_at) VALUES ($1, $2, $3, now() - make_interval(mins => $4))', [hubId, account.id, kind, minutes]);
    return { id: account.id, address: account.address };
  };
  const remaining = async (): Promise<number> => (await pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM slot_reservation')).rows[0]!.n;

  it('SPEC-2/AC-149 tiến trình chuyển bị giết giữa chừng: sau 30 phút và một lượt quét, hub-1 hết bị giữ chỗ move_source, có log và cảnh báo', async () => {
    const hubId = await seedHub(pool, { capacity: 30 });
    const chi = await reserveAged(hubId, 'chi', 'enabled', 'move_source', 31);

    const swept = await job.sweep();

    expect(swept).toEqual([{ accountId: chi.id, hubId, kind: 'move_source' }]);
    expect(await remaining()).toBe(0);
    expect(logLines.join('')).toContain('slot_reservation_swept');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.text).toContain(chi.address);
  });

  it('SPEC-2/AC-149 chưa đủ 30 phút, account còn setup_incomplete hay cleanup_pending, hoặc địa chỉ đang được xử lý: không quét', async () => {
    const hubId = await seedHub(pool, { capacity: 30 });
    await reserveAged(hubId, 'moi', 'enabled', 'move_source', 29);
    await reserveAged(hubId, 'dang-cap', 'setup_incomplete', 'create', 90);
    await reserveAged(hubId, 'dang-xoa', 'cleanup_pending', 'create', 90);
    const busy = await reserveAged(hubId, 'dang-chay', 'enabled', 'move_source', 90);

    const lock = new AddressLock(pool);
    const sweptWhileBusy = await lock.run(busy.address, () => job.sweep());

    expect(sweptWhileBusy).toEqual([]);
    expect(await remaining()).toBe(4);
    expect(alerts).toHaveLength(0);

    // Hết bận thì quét được đúng dòng đó.
    expect(await job.sweep()).toHaveLength(1);
    expect(await remaining()).toBe(3);
  });

  it('SPEC-2/AC-149 job đăng ký lịch mỗi 10 phút, không chạy bù', () => {
    expect(job.name).toBe('slot-reservation-sweep');
    expect(job.schedule).toBe('*/10 * * * *');
    expect(job.catchUp).toBe(false);
  });
});
