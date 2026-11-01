import 'reflect-metadata';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/common/errors/error-codes';
import type { Tx } from '../../src/db/transaction';
import { DirectoryClient } from '../../src/google/directory.client';
import { AddressLock } from '../../src/provisioning/address-lock';
import { HubLoadReader } from '../../src/provisioning/hub-load.reader';
import { HubRepository } from '../../src/provisioning/hub.repository';
import { SlotReservationService } from '../../src/provisioning/slot-reservation.service';
import { seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-09, DSN-1/RZ-25 bước 1 tới 3: khóa theo địa chỉ, đọc tải Google trước giao dịch, giao dịch ngắn giữ chỗ dưới khóa dòng hub.
// Postgres thật (Testcontainers), Google là máy chủ giả qua HTTP thật.
const DIRECTORY_ADMIN = testAddress('dir-admin');

describe('giữ chỗ hub có khóa (DSN-1/RZ-25)', () => {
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

  // Hub trong DB và trên Google với `load` địa chỉ chuyển về hub (chia đôi group có hub là thành viên và plain alias, đúng hai nguồn của tải Google).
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

  // Bộ tạo account setup_incomplete trong cùng giao dịch giữ chỗ (SPEC-2/R-04).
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
  const reserveOn = (hubId: string | null, address: string) =>
    lock.run(address, () => service.reserve({ address, hubId, createAccount: createAccount(address) }));
  const count = async (table: string): Promise<number> => (await pool.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table}`)).rows[0]!.n;
  const rejection = async (promise: Promise<unknown>): Promise<AppError> => {
    const error = await promise.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  };

  it('SPEC-2/AC-08 hub-2 disabled: tạo alias trên hub-2 bị từ chối với lỗi hub, không ghi gì', async () => {
    const hub2 = await addHub('hub-2', 3, { state: 'disabled' });

    const error = await rejection(reserveOn(hub2.id, testAddress('hoa')));

    expect(error.code).toBe('HUB_UNAVAILABLE');
    expect(error.getStatus()).toBe(409);
    expect(await count('account')).toBe(0);
    expect(await count('slot_reservation')).toBe(0);
  });

  it('SPEC-2/R-11 hub retiring bị từ chối với lỗi hub, không ghi gì', async () => {
    const hub = await addHub('hub-r', 3, { retiring: true });

    const error = await rejection(reserveOn(hub.id, testAddress('hoa')));

    expect(error.code).toBe('HUB_UNAVAILABLE');
    expect(await count('account')).toBe(0);
    expect(await count('slot_reservation')).toBe(0);
  });

  it('SPEC-2/AC-09 Google chuyển 30 địa chỉ về hub-3 (sức chứa 30): từ chối hub đầy kèm 30/30, không có tài khoản và không có group nào được tạo', async () => {
    const hub3 = await addHub('hub-3', 30);
    const address = testAddress('hoa');

    const error = await rejection(reserveOn(hub3.id, address));

    expect(error.code).toBe('HUB_FULL');
    expect(error.getStatus()).toBe(409);
    expect(error.details).toEqual({ load: 30, capacity: 30 });
    expect(await count('account')).toBe(0);
    expect(await count('slot_reservation')).toBe(0);
    expect(fake.hasGroup(address)).toBe(false);
  });

  it('SPEC-2/AC-10 Google chuyển 29 địa chỉ về hub-3 (sức chứa 30): tài khoản được tạo ở setup incomplete và giữ một chỗ', async () => {
    const hub3 = await addHub('hub-3', 29);
    const address = testAddress('hoa');

    const result = await reserveOn(hub3.id, address);

    const account = (await pool.query<{ id: string; state: string; hub_id: string }>('SELECT id, state, hub_id FROM account WHERE address = $1', [address])).rows[0]!;
    expect(account.state).toBe('setup_incomplete');
    expect(account.hub_id).toBe(hub3.id);
    expect(result).toEqual({ hubId: hub3.id, accountId: account.id });
    const held = await pool.query<{ hub_id: string; kind: string }>('SELECT hub_id, kind FROM slot_reservation WHERE account_id = $1', [account.id]);
    expect(held.rows).toEqual([{ hub_id: hub3.id, kind: 'create' }]);
  });

  it('SPEC-2/AC-39 mọi hub enabled đều 30/30: tạo alias không chọn hub bị từ chối với thông báo sức chứa, không ghi gì', async () => {
    await addHub('hub-a', 30);
    await addHub('hub-b', 30);

    const error = await rejection(reserveOn(null, testAddress('hoa')));

    expect(error.code).toBe('NO_HUB_CAPACITY');
    expect(error.getStatus()).toBe(409);
    expect(await count('account')).toBe(0);
    expect(await count('slot_reservation')).toBe(0);
  });

  it('SPEC-2/R-02 không chọn hub thì lấy hub ít tải nhất', async () => {
    await addHub('hub-a', 9);
    const light = await addHub('hub-b', 3);

    const result = await reserveOn(null, testAddress('hoa'));

    expect(result.hubId).toBe(light.id);
  });

  it('SPEC-2/AC-102 địa chỉ đang được cấp phát: gửi lại hoặc xóa cùng địa chỉ bị từ chối ngay "đang xử lý", không đổi gì', async () => {
    const hub = await addHub('hub-1', 3);
    const address = testAddress('hoa');
    let ran = 0;

    await lock.run(address, async () => {
      const resend = await rejection(lock.run(address, async () => void (ran += 1)));
      const remove = await rejection(lock.run(address, async () => void (ran += 1)));
      const create = await rejection(reserveOn(hub.id, address));
      for (const error of [resend, remove, create]) {
        expect(error.code).toBe('PROCESSING');
        expect(error.getStatus()).toBe(409);
      }
    });

    expect(ran).toBe(0);
    expect(await count('account')).toBe(0);
    expect(await count('slot_reservation')).toBe(0);
    // Khóa nhả ở finally: lần sau lấy được.
    await expect(lock.run(address, async () => 'ok')).resolves.toBe('ok');
  });

  it('SPEC-2/AC-102 khóa nhả cả khi fn ném lỗi', async () => {
    const address = testAddress('hoa');

    await expect(lock.run(address, async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');

    await expect(lock.run(address, async () => 'ok')).resolves.toBe('ok');
  });

  it('SPEC-2/AC-103 hub-1 enabled 29/30, một lần tạo alias trên hub-1 đang chạy: tạo alias khác bị từ chối ngay "đang xử lý", không có tài khoản mới, tải hub-1 vẫn 29', async () => {
    const hub1 = await addHub('hub-1', 29);
    await reserveOn(hub1.id, testAddress('dang-chay'));
    expect(await count('slot_reservation')).toBe(1);
    expect(await count('account')).toBe(1);

    const error = await rejection(reserveOn(hub1.id, testAddress('khac')));

    expect(error.code).toBe('PROCESSING');
    expect(error.getStatus()).toBe(409);
    expect(await count('account')).toBe(1);
    expect(await count('slot_reservation')).toBe(1);
    expect((await new HubLoadReader(new DirectoryClient({ getAccessToken: async () => 'test-token' }, { directoryAdmin: DIRECTORY_ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl })).read(hub1.address)).count).toBe(29);
  });

  it('SPEC-2/AC-103 hub còn một chỗ, hai địa chỉ khác nhau cùng lúc: đúng một lần thành công, lần kia "đang xử lý"', async () => {
    const hub1 = await addHub('hub-1', 29);

    const results = await Promise.allSettled([reserveOn(hub1.id, testAddress('hoa')), reserveOn(hub1.id, testAddress('chi'))]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect((failed.reason as AppError).code).toBe('PROCESSING');
    expect(await count('account')).toBe(1);
    expect(await count('slot_reservation')).toBe(1);
  });

  it('DSN-1/RZ-25 hub còn 20 chỗ, hai địa chỉ khác nhau song song: cả hai thành công', async () => {
    const hub = await addHub('hub-1', 10);

    await Promise.all([reserveOn(hub.id, testAddress('hoa')), reserveOn(hub.id, testAddress('chi'))]);

    expect(await count('account')).toBe(2);
    expect(await count('slot_reservation')).toBe(2);
  });

  it('DSN-1/RZ-25 hub đầy do chỗ giữ chỉ có move_source của địa chỉ đã rời tải Google: hub đầy, không phải "đang xử lý"', async () => {
    const hub1 = await addHub('hub-1', 29);
    const moving = testAddress('chi');
    const movingId = await createAccount(moving)({ query: (text: string, values?: unknown[]) => pool.query(text, values) } as unknown as Tx, hub1.id);
    await pool.query("INSERT INTO slot_reservation (hub_id, account_id, kind) VALUES ($1, $2, 'move_source')", [hub1.id, movingId]);

    const error = await rejection(reserveOn(hub1.id, testAddress('hoa')));

    expect(error.code).toBe('HUB_FULL');
    expect(error.details).toEqual({ load: 30, capacity: 30 });
  });
});
