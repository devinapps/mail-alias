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

// PLAN-3/TK-30, DSN-1/API-41..43, DSN-1/RZ-34, SPEC-2/R-13: tắt, bật lại hub và sửa sức chứa. Directory và Gmail đi tới FakeGoogle (HTTP thật), token qua TokenProvider thật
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

describe('tắt, bật lại hub và sửa sức chứa (DSN-1/API-41..43, SPEC-2/R-13)', () => {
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
  const call = (method: string, path: string, body?: unknown, who: string = cookie) =>
    fetch(`${harness.baseUrl}/api/admin/hubs${path}`, { method, headers: { cookie: who, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const stateOf = async (id: string): Promise<string> => (await pool.query<{ state: string }>('SELECT state FROM hub WHERE id = $1', [id])).rows[0]!.state;
  const capacityOf = async (id: string): Promise<number> => (await pool.query<{ capacity: number }>('SELECT capacity FROM hub WHERE id = $1', [id])).rows[0]!.capacity;
  const selectableIds = async (): Promise<string[]> =>
    ((await (await call('GET', '/selectable')).json()) as { items: { id: string }[] }).items.map((item) => item.id);
  // Hub trên Google với `load` plain alias chuyển về hub.
  async function addHub(name: string, load: number, fields: Record<string, unknown> = {}): Promise<{ id: string; address: string }> {
    const address = testAddress(name);
    const id = await seedHub(pool, { address, ...fields });
    fake.addUser(address);
    fake.addMailbox(address, { token: `tok-${address}` });
    for (let index = 0; index < load; index += 1) fake.addUserAlias(address, testAddress(`${name}-x${index}`));
    return { id, address };
  }

  it('SPEC-2/AC-44 hub-2 enabled có lịch sử và 0 alias, admin tắt: không còn trong ô chọn, vẫn trong danh sách hub ở trạng thái disabled', async () => {
    const hub2 = await addHub('hub-2', 0);
    expect(await selectableIds()).toEqual([hub2.id]);
    const response = await call('POST', `/${hub2.id}/disable`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'disabled' });
    expect(await selectableIds()).toEqual([]);
    const list = (await (await call('GET', '')).json()) as { items: { id: string; state: string }[] };
    expect(list.items).toEqual([expect.objectContaining({ id: hub2.id, state: 'disabled' })]);
  });

  it('SPEC-2/AC-45 hub-2 đã disabled, tắt lần nữa: từ chối, không đổi gì', async () => {
    const hub2 = await addHub('hub-2', 0, { state: 'disabled' });
    const response = await call('POST', `/${hub2.id}/disable`);
    expect(response.status).toBe(409);
    expect(await stateOf(hub2.id)).toBe('disabled');
  });

  it('SPEC-2/AC-107 hub-2 enabled có 1 alias, tắt: từ chối, hub-2 vẫn enabled, alias vẫn ở hub-2', async () => {
    const hub2 = await addHub('hub-2', 0);
    const alias = (await seedAccount(pool, { role: 'alias', hubId: hub2.id })).account;
    const response = await call('POST', `/${hub2.id}/disable`);
    expect(response.status).toBe(409);
    expect(await stateOf(hub2.id)).toBe('enabled');
    expect((await pool.query<{ hub_id: string }>('SELECT hub_id FROM account WHERE id = $1', [alias.id])).rows[0]!.hub_id).toBe(hub2.id);
  });

  it('SPEC-2/AC-66 hub-3 sức chứa 30, tải 0, đặt 0, 1, 30, 31: 0 và 31 bị từ chối và không đổi, 1 và 30 được lưu', async () => {
    const hub3 = await addHub('hub-3', 0);
    for (const bad of [0, 31]) {
      expect((await call('PATCH', `/${hub3.id}/capacity`, { capacity: bad })).status).toBe(400);
      expect(await capacityOf(hub3.id)).toBe(30);
    }
    expect((await call('PATCH', `/${hub3.id}/capacity`, { capacity: 1 })).status).toBe(200);
    expect(await capacityOf(hub3.id)).toBe(1);
    const last = await call('PATCH', `/${hub3.id}/capacity`, { capacity: 30 });
    expect(last.status).toBe(200);
    expect(await last.json()).toEqual({ capacity: 30, accepting_new: true });
    expect(await capacityOf(hub3.id)).toBe(30);
    expect((await call('PATCH', `/${hub3.id}/capacity`, { capacity: 1.5 })).status).toBe(400);
    expect((await call('PATCH', `/${hub3.id}/capacity`, { capacity: '5' })).status).toBe(400);
  });

  it('SPEC-2/AC-67 hub-2 disabled, app mạo danh được hộp thư: bật lại, hub-2 enabled và có lại trong ô chọn', async () => {
    const hub2 = await addHub('hub-2', 0, { state: 'disabled' });
    expect(await selectableIds()).toEqual([]);
    const response = await call('POST', `/${hub2.id}/enable`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: 'enabled' });
    expect(await stateOf(hub2.id)).toBe('enabled');
    expect(await selectableIds()).toEqual([hub2.id]);
  });

  it('SPEC-2/AC-68 hub-2 disabled, delegation không còn cho mạo danh: bật lại bị từ chối kèm lời giải thích, hub-2 vẫn disabled', async () => {
    const hub2 = await addHub('hub-2', 0, { state: 'disabled' });
    exchangeFailure = () => ({ status: 400, body: { error: 'unauthorized_client' } });
    const response = await call('POST', `/${hub2.id}/enable`);
    expect(response.status).toBe(422);
    const body = (await response.json()) as { details?: { explanation?: string } };
    expect(body.details?.explanation).toContain('delegation chưa ủy quyền');
    expect(body.details?.explanation).toContain('Cách sửa');
    expect(await stateOf(hub2.id)).toBe('disabled');
  });

  it('SPEC-2/AC-108 hub-3 enabled 20/30, đặt sức chứa 15: lưu 15, không trong ô chọn, không alias nào bị chuyển; tải về 14 thì có lại', async () => {
    const hub3 = await addHub('hub-3', 20);
    const alias = (await seedAccount(pool, { role: 'alias', hubId: hub3.id })).account;
    const response = await call('PATCH', `/${hub3.id}/capacity`, { capacity: 15 });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ capacity: 15, accepting_new: false });
    expect(await capacityOf(hub3.id)).toBe(15);
    expect(await selectableIds()).toEqual([]);
    expect((await pool.query<{ hub_id: string }>('SELECT hub_id FROM account WHERE id = $1', [alias.id])).rows[0]!.hub_id).toBe(hub3.id);
    fake.reset();
    fake.addUser(ADMIN, { isAdmin: true });
    fake.addUser(hub3.address);
    for (let index = 0; index < 14; index += 1) fake.addUserAlias(hub3.address, testAddress(`hub-3-y${index}`));
    expect(await selectableIds()).toEqual([hub3.id]);
  });

  it('hub không có là 404; alias nhận 403 và không đổi gì; mỗi thao tác có một bản ghi audit', async () => {
    const audited = async (action: string): Promise<number> => Number((await pool.query<{ n: string }>('SELECT COUNT(*) AS n FROM audit_entry WHERE action = $1', [action])).rows[0]!.n);
    const before = { disable: await audited('hub_disable'), enable: await audited('hub_enable'), capacity: await audited('hub_capacity') };
    const hub2 = await addHub('hub-2', 0);
    const aliasCookie = await login((await seedAccount(pool, { role: 'alias', hubId: hub2.id })).account.address);
    expect((await call('POST', `/${hub2.id}/disable`, undefined, aliasCookie)).status).toBe(403);
    expect((await call('PATCH', `/${hub2.id}/capacity`, { capacity: 5 }, aliasCookie)).status).toBe(403);
    expect((await call('POST', `/${hub2.id}/enable`, undefined, aliasCookie)).status).toBe(403);
    expect(await stateOf(hub2.id)).toBe('enabled');
    expect(await capacityOf(hub2.id)).toBe(30);
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await call('POST', `/${missing}/disable`)).status).toBe(404);
    expect((await call('POST', `/${missing}/enable`)).status).toBe(404);
    expect((await call('PATCH', `/${missing}/capacity`, { capacity: 5 })).status).toBe(404);
    expect((await call('POST', '/khong-phai-uuid/disable')).status).toBe(404);
    expect((await audited('hub_disable')) - before.disable).toBe(3);
    expect((await audited('hub_enable')) - before.enable).toBe(2);
    expect((await audited('hub_capacity')) - before.capacity).toBe(2);
  });
});
