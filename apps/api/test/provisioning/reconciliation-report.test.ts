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

// PLAN-3/TK-32, DSN-1/API-59 (xem và chạy), DSN-1/RZ-35: báo cáo đối soát. Google là máy chủ giả (HTTP thật), Postgres thật; bộ gửi cảnh báo là bản giả đếm lời gọi.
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

describe('báo cáo đối soát (DSN-1/API-59)', () => {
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

  it('SPEC-2/AC-46 Google chuyển một địa chỉ về hub-1 nhưng app không có tài khoản đó, một login admin không có hub: báo cáo liệt kê địa chỉ là chênh lệch của hub-1, không liệt kê login admin, vận hành nhận cảnh báo, app không đổi gì', async () => {
    const x = testAddress('x');
    const hub1 = await addHub('hub-1', [x]);
    const before = {
      accounts: (await pool.query('SELECT id, address, role, state, hub_id FROM account ORDER BY id')).rows,
      hubs: (await pool.query('SELECT id, address, state, capacity, stored_load, retiring FROM hub ORDER BY id')).rows,
    };

    const runId = await run();
    const report = await latest();

    expect(report.run_id).toBe(runId);
    const hub = report.hubs.find((entry) => entry.hub_id === hub1.id)!;
    expect(hub.items).toHaveLength(1);
    expect(hub.items[0]).toMatchObject({ kind: 'google_only', address: x, acknowledged_at: null });
    expect(JSON.stringify(report)).not.toContain((before.accounts as { address: string; role: string }[]).find((row) => row.role === 'admin')!.address);
    expect(alerts).toHaveLength(1);
    expect({
      accounts: (await pool.query('SELECT id, address, role, state, hub_id FROM account ORDER BY id')).rows,
      hubs: (await pool.query('SELECT id, address, state, capacity, stored_load, retiring FROM hub ORDER BY id')).rows,
    }).toEqual(before);
  });

  it('SPEC-2/AC-46 địa chỉ app gán cho hub-1 mà Google không chuyển về hub-1 là chênh lệch app_only, và tải lưu lệch tải Google là stored_load_mismatch không có địa chỉ', async () => {
    const hub1 = await addHub('hub-1', [], { stored_load: 3 });
    const { account } = await seedAccount(pool, { hubId: hub1.id });

    await run();
    const items = (await latest()).hubs.find((entry) => entry.hub_id === hub1.id)!.items;

    expect(items).toHaveLength(2);
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'app_only', address: account.address }),
        expect.objectContaining({ kind: 'stored_load_mismatch', address: null, app_value: '3', google_value: '0' }),
      ]),
    );
    expect(alerts).toHaveLength(1);
  });

  it('SPEC-2/AC-46 app và Google khớp nhau (kể cả tải lưu): báo cáo không có chênh lệch và không gửi cảnh báo', async () => {
    const hub1 = await addHub('hub-1', []);
    const { account } = await seedAccount(pool, { hubId: hub1.id });
    fake.addGroup(account.address, { members: [hub1.address] });
    await pool.query('UPDATE hub SET stored_load = 1 WHERE id = $1', [hub1.id]);

    await run();

    expect((await latest()).hubs.flatMap((entry) => entry.items)).toEqual([]);
    expect(alerts).toHaveLength(0);
  });

  it('SPEC-2/AC-46 alias nhận 403 khi xem hay chạy báo cáo', async () => {
    const hub1 = await addHub('hub-1', []);
    const cookie = await login((await seedAccount(pool, { hubId: hub1.id })).account.address);

    expect((await call('GET', '', cookie)).status).toBe(403);
    expect((await call('POST', '/run', cookie)).status).toBe(403);
  });
});
