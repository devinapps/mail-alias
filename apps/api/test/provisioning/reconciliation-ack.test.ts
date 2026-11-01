import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertSender } from '../../src/alerts/alert-sender';
import { DirectoryClient } from '../../src/google/directory.client';
import { ReconciliationModule } from '../../src/provisioning/reconciliation.controller';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-33, DSN-1/API-59 (acknowledge), DSN-1/RZ-35: xác nhận chênh lệch đối soát. Google là máy chủ giả (HTTP thật), Postgres thật; bộ gửi cảnh báo là bản giả đếm lời gọi.
const PASSWORD = 'Aa1!aaaa';
const DIRECTORY_ADMIN = testAddress('dir-admin');

interface Item {
  id: string;
  kind: string;
  address: string | null;
  app_value: string | null;
  google_value: string | null;
  acknowledged_at: string | null;
}
interface Report {
  run_id: string | null;
  hubs: { hub_id: string; address: string; items: Item[] }[];
}

describe('xác nhận chênh lệch đối soát (DSN-1/API-59)', () => {
  const fake = new FakeGoogle();
  const alerts: { subject: string; text: string }[] = [];
  let harness: Harness;
  let pool: Pool;
  let adminCookie: string;

  beforeAll(async () => {
    await fake.start();
    const directory = new DirectoryClient({ getAccessToken: async () => 'test-token' }, { directoryAdmin: DIRECTORY_ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl });
    const sender = { send: async (content: { subject: string; text: string }) => (alerts.push(content), true) };
    @Global()
    @Module({
      providers: [
        { provide: DirectoryClient, useValue: directory },
        { provide: AlertSender, useValue: sender },
      ],
      exports: [DirectoryClient, AlertSender],
    })
    class TestGoogleModule {}
    harness = await startHarness([TestGoogleModule, ReconciliationModule]);
    pool = harness.pool;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    alerts.length = 0;
    for (const table of ['reconciliation_item', 'reconciliation_run', 'slot_reservation', 'login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    adminCookie = await login((await seedAccount(pool, { role: 'admin', hubId: null })).account.address);
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const call = (method: string, path: string, cookie: string | null = adminCookie) => fetch(`${harness.baseUrl}/api/admin/reconciliation${path}`, { method, headers: cookie === null ? {} : { cookie } });
  const run = async (): Promise<string> => {
    const response = await call('POST', '/run');
    expect(response.status).toBe(202);
    return ((await response.json()) as { run_id: string }).run_id;
  };
  const latest = async (): Promise<Report> => {
    const response = await call('GET', '');
    expect(response.status).toBe(200);
    return (await response.json()) as Report;
  };

  // Hub trong DB và trên Google; mỗi địa chỉ chuyển về hub là group có hub là thành viên (một nguồn của tải Google, DSN-1/RZ-33).
  async function addHub(name: string, googleAddresses: string[], fields: Record<string, unknown> = {}): Promise<{ id: string; address: string }> {
    const address = testAddress(name);
    const id = await seedHub(pool, { address, stored_load: googleAddresses.length, ...fields });
    fake.addUser(address);
    for (const target of googleAddresses) fake.addGroup(target, { members: [address] });
    return { id, address };
  }

  const ack = (id: string, cookie: string | null = adminCookie) => call('POST', `/items/${id}/acknowledge`, cookie);
  const auditCount = async (target: string): Promise<number> => Number((await pool.query("SELECT count(*) FROM audit_entry WHERE action = 'reconciliation_acknowledge' AND target = $1", [target])).rows[0].count);
  const storedLoad = async (hubId: string): Promise<number> => (await pool.query('SELECT stored_load FROM hub WHERE id = $1', [hubId])).rows[0].stored_load;

  it('SPEC-2/AC-95 admin xác nhận một chênh lệch: có đúng một bản ghi audit cho việc xác nhận', async () => {
    const hub1 = await addHub('hub-1', [testAddress('x')]);
    await run();
    const item = (await latest()).hubs.find((entry) => entry.hub_id === hub1.id)!.items[0]!;

    const response = await ack(item.id);

    expect(response.status).toBe(200);
    expect(await auditCount(item.id)).toBe(1);
  });

  it('SPEC-2/AC-109 hub-1 có 3 chênh lệch mỗi loại, tải lưu 28, Google chuyển 30 địa chỉ: xác nhận từng cái thì tải lưu thành 30, cả 3 được đánh dấu đã xem, không lệnh ghi nào tới Google', async () => {
    const thirty = Array.from({ length: 30 }, (_, index) => testAddress(`g${index}`));
    const hub1 = await addHub('hub-1', thirty, { stored_load: 28 });
    const { account } = await seedAccount(pool, { hubId: hub1.id });
    await run();
    const items = (await latest()).hubs.find((entry) => entry.hub_id === hub1.id)!.items;
    expect(items.map((item) => item.kind).sort()).toEqual(expect.arrayContaining(['app_only', 'google_only', 'stored_load_mismatch']));
    expect(items.some((item) => item.address === account.address)).toBe(true);
    const callsBefore = fake.calls.length;

    for (const item of items) {
      const response = await ack(item.id);
      expect(response.status).toBe(200);
      expect(((await response.json()) as { stored_load: number }).stored_load).toBe(30);
    }

    expect(await storedLoad(hub1.id)).toBe(30);
    const after = (await latest()).hubs.find((entry) => entry.hub_id === hub1.id)!.items;
    expect(after.every((item) => item.acknowledged_at !== null)).toBe(true);
    const writes = fake.calls.slice(callsBefore).filter((call) => call.method !== 'GET');
    expect(writes).toEqual([]);
  });

  it('SPEC-2/AC-135 Google chuyển x về hub-1 nhưng app gán x cho hub-2: x chỉ là chênh lệch, xác nhận chỉ cập nhật tải lưu và không lệnh ghi nào tới Google', async () => {
    const x = testAddress('x');
    const hub1 = await addHub('hub-1', [x], { stored_load: 0 });
    const hub2 = await addHub('hub-2', []);
    await seedAccount(pool, { hubId: hub2.id, address: x });
    await run();
    const report = await latest();
    const items = report.hubs.find((entry) => entry.hub_id === hub1.id)!.items;
    expect(items.filter((item) => item.address === x)).toHaveLength(1);
    expect(items.find((item) => item.address === x)).toMatchObject({ kind: 'google_only' });
    const accountsBefore = (await pool.query('SELECT id, address, state, hub_id FROM account ORDER BY id')).rows;
    const callsBefore = fake.calls.length;

    for (const item of items) expect((await ack(item.id)).status).toBe(200);

    expect(await storedLoad(hub1.id)).toBe(1);
    expect((await pool.query('SELECT id, address, state, hub_id FROM account ORDER BY id')).rows).toEqual(accountsBefore);
    expect(fake.calls.slice(callsBefore).filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('SPEC-2/AC-95 xác nhận lần hai trả 409, id lạ trả 404, alias nhận 403 và không đổi gì', async () => {
    const hub1 = await addHub('hub-1', [testAddress('x')]);
    await run();
    const item = (await latest()).hubs.find((entry) => entry.hub_id === hub1.id)!.items[0]!;
    const aliasCookie = await login((await seedAccount(pool, { hubId: hub1.id })).account.address);

    expect((await ack(item.id, aliasCookie)).status).toBe(403);
    expect((await latest()).hubs[0]!.items[0]!.acknowledged_at).toBeNull();
    expect((await ack(item.id)).status).toBe(200);
    const second = await ack(item.id);
    expect(second.status).toBe(409);
    expect((await ack('00000000-0000-4000-8000-000000000000')).status).toBe(404);
    expect((await ack('khong-phai-uuid')).status).toBe(404);
  });
});
