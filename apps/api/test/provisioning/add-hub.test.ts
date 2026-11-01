import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { PG_POOL } from '../../src/db/db.module';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import { TokenProvider } from '../../src/google/token-provider';
import { ProvisioningModule } from '../../src/provisioning/provisioning.module';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-29, DSN-1/API-40, DSN-1/RZ-34, SPEC-2/R-13: thêm hub. Directory và Gmail đi tới FakeGoogle (HTTP thật), token qua TokenProvider thật
// với fetch giả cho IAM và OAuth; Postgres thật.
const ADMIN = BASE_CONFIG_VALUES.directoryAdmin;
const SERVICE_ACCOUNT = testAddress('backend');
const PASSWORD = 'Aa1!aaaa';
const fake = new FakeGoogle();
let exchangeFailure: ((claims: { sub: string }) => { status: number; body: unknown } | undefined) | undefined;

const reply = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fakeTokenFetch: typeof fetch = async (input, init) => {
  const url = String(input);
  const body = String(init?.body ?? '');
  if (url.endsWith(':signJwt')) {
    const payload = (JSON.parse(body) as { payload: string }).payload;
    return reply(200, { keyId: 'k1', signedJwt: `hdr.${Buffer.from(payload).toString('base64url')}.sig` });
  }
  const assertion = new URLSearchParams(body).get('assertion') as string;
  const claims = JSON.parse(Buffer.from(assertion.split('.')[1]!, 'base64url').toString('utf8')) as { sub: string };
  const failed = exchangeFailure?.(claims);
  if (failed) return reply(failed.status, failed.body);
  return reply(200, { access_token: `tok-${claims.sub}`, expires_in: 3600, token_type: 'Bearer' });
};

@Global()
@Module({
  providers: [
    {
      provide: ImpersonationGate,
      inject: [PG_POOL],
      useFactory: (pool: Pool) =>
        new ImpersonationGate({
          logger: createLogger(),
          hubAddresses: async () => (await pool.query<{ address: string }>('SELECT address FROM hub')).rows.map((row) => row.address),
          directoryAdmin: ADMIN,
          probeMailboxes: [BASE_CONFIG_VALUES.probeMailbox],
          linkedMailboxes: [],
        }),
    },
    { provide: TokenProvider, useFactory: () => new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'federated', logger: createLogger(), fetch: fakeTokenFetch }) },
    GoogleAuthService,
    { provide: DirectoryClient, inject: [GoogleAuthService], useFactory: (auth: GoogleAuthService) => new DirectoryClient(auth, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl }) },
    { provide: GmailMailClient, inject: [GoogleAuthService], useFactory: (auth: GoogleAuthService) => new GmailMailClient(auth, { baseUrl: fake.baseUrl }) },
  ],
  exports: [GoogleAuthService, DirectoryClient, GmailMailClient, ImpersonationGate],
})
class GoogleStubModule {}

describe('thêm hub (DSN-1/API-40, SPEC-2/R-13)', () => {
  let harness: Harness;
  let pool: Pool;
  let cookie: string;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness([GoogleStubModule, ProvisioningModule]);
    pool = harness.pool;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    exchangeFailure = undefined;
    for (const table of ['slot_reservation', 'login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    fake.addUser(ADMIN, { isAdmin: true });
    cookie = await login((await seedAccount(pool, { role: 'admin', hubId: null })).account.address);
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const post = (body: unknown, who: string = cookie) =>
    fetch(`${harness.baseUrl}/api/admin/hubs`, { method: 'POST', headers: { cookie: who, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const hubCount = async (): Promise<number> => Number((await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM hub')).rows[0]!.n);
  const mailbox = (address: string) => fake.addMailbox(address, { token: `tok-${address}` });

  it('SPEC-2/AC-42 hub6 là user có licence và mạo danh được: hub enabled và có trong ô chọn ngay, không có bước đồng ý hay đăng nhập trình duyệt', async () => {
    const hub6 = testAddress('hub6');
    fake.addUser(hub6);
    mailbox(hub6);
    const response = await post({ address: hub6 });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { hub: { id: string; address: string; state: string; capacity: number } };
    expect(body.hub).toMatchObject({ address: hub6, state: 'enabled' });
    expect(response.headers.get('location')).toBeNull();
    const selectable = (await (await fetch(`${harness.baseUrl}/api/admin/hubs/selectable`, { headers: { cookie } })).json()) as { items: { address: string }[] };
    expect(selectable.items.map((item) => item.address)).toEqual([hub6]);
    // Địa chỉ ứng viên chỉ nằm trong cổng mạo danh trong lần thêm: hub không thêm được thì sau đó bị từ chối.
    const gate = harness.app.get(ImpersonationGate, { strict: false });
    const other = testAddress('hub-other');
    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, other)).rejects.toThrow();
  });

  it('SPEC-2/AC-43 hub7 không mạo danh được vì delegation chưa ủy quyền: không hub nào được thêm, thông báo nêu delegation chưa ủy quyền và cách sửa', async () => {
    const hub7 = testAddress('hub7');
    fake.addUser(hub7);
    mailbox(hub7);
    exchangeFailure = () => ({ status: 400, body: { error: 'unauthorized_client' } });
    const response = await post({ address: hub7 });
    expect(response.status).toBe(422);
    const body = (await response.json()) as { details?: { explanation?: string } };
    expect(body.details?.explanation).toContain('delegation chưa ủy quyền');
    expect(body.details?.explanation).toContain('Cách sửa');
    expect(await hubCount()).toBe(0);
    // Hết lần thêm thì địa chỉ ứng viên ra khỏi cổng mạo danh.
    const gate = harness.app.get(ImpersonationGate, { strict: false });
    await expect(gate.assertAllowed(GOOGLE_FLOW.candidate_hub, hub7)).rejects.toThrow();
  });

  it('SPEC-2/AC-81 giang là group alias của hub-1: bị từ chối vì không phải user có licence, không hub nào được thêm', async () => {
    const giang = testAddress('giang');
    fake.addGroup(giang, { members: [testAddress('hub-1')] });
    const response = await post({ address: giang });
    expect(response.status).toBe(409);
    expect(await hubCount()).toBe(0);
  });

  it('SPEC-2/AC-81 user không có hộp thư (không licence) hoặc là admin Workspace cũng bị từ chối', async () => {
    const nolicence = testAddress('nolicence');
    fake.addUser(nolicence, { isMailboxSetup: false });
    const isAdmin = testAddress('ws-admin');
    fake.addUser(isAdmin, { isAdmin: true });
    expect((await post({ address: nolicence })).status).toBe(409);
    expect((await post({ address: isAdmin })).status).toBe(409);
    expect(await hubCount()).toBe(0);
  });

  it('SPEC-2/AC-82 hub1 đã là hub: thêm lần nữa bị từ chối, không có hub thứ hai', async () => {
    const hub1 = testAddress('hub1');
    await seedHub(pool, { address: hub1 });
    fake.addUser(hub1);
    mailbox(hub1);
    const response = await post({ address: hub1 });
    expect(response.status).toBe(409);
    expect(await hubCount()).toBe(1);
  });

  it('SPEC-2/AC-83 địa chỉ quản trị viên directory cấu hình: bị từ chối', async () => {
    const response = await post({ address: ADMIN });
    expect(response.status).toBe(409);
    expect(await hubCount()).toBe(0);
  });

  it('SPEC-2/AC-106 không truyền sức chứa: hub có sức chứa 30', async () => {
    const hub6 = testAddress('hub6');
    fake.addUser(hub6);
    mailbox(hub6);
    const response = await post({ address: hub6 });
    expect(response.status).toBe(201);
    expect(((await response.json()) as { hub: { capacity: number } }).hub.capacity).toBe(30);
    expect((await pool.query<{ capacity: number }>('SELECT capacity FROM hub WHERE address = $1', [hub6])).rows[0]!.capacity).toBe(30);
  });

  it('thiếu địa chỉ là 400; alias nhận 403; mỗi lần thử có đúng một bản ghi audit', async () => {
    const before = Number((await pool.query<{ n: string }>("SELECT COUNT(*) AS n FROM audit_entry WHERE action = 'hub_add'")).rows[0]!.n);
    expect((await post({})).status).toBe(400);
    expect((await post({ address: ADMIN })).status).toBe(409);
    const hubId = await seedHub(pool, { address: testAddress('hub-1') });
    const alias = (await seedAccount(pool, { role: 'alias', hubId })).account;
    expect((await post({ address: testAddress('x') }, await login(alias.address))).status).toBe(403);
    const after = Number((await pool.query<{ n: string }>("SELECT COUNT(*) AS n FROM audit_entry WHERE action = 'hub_add'")).rows[0]!.n);
    expect(after - before).toBe(3);
  });
});
