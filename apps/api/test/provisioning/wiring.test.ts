import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_RUNTIME_OVERRIDES } from '../../src/google/google-runtime';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-53: AppModule thật nối các module của PLAN-3. Google giả: token qua GOOGLE_RUNTIME_OVERRIDES.fetch, Directory và Gmail send-as
// qua fetch toàn cục được thay trước khi ứng dụng dựng (client lấy `fetch` lúc khởi tạo).
const PASSWORD = 'Aa1!aaaa';
const JSON_HEADERS = { 'content-type': 'application/json' };
const notFound = (): Response =>
  new Response(JSON.stringify({ error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] } }), { status: 404, headers: JSON_HEADERS });

describe('nối module PLAN-3 vào AppModule (PLAN-3/TK-53)', () => {
  const realFetch = globalThis.fetch;
  let harness: Harness;
  let pool: Pool;
  let hubAddress: string;

  // Subject trong `unreachableSubjects` bị Google từ chối mạo danh (invalid_grant).
  const unreachableSubjects = new Set<string>();
  const subjectOfAssertion = new Map<string, string>();
  const tokenFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.includes(':signJwt')) {
      const payload = JSON.parse((JSON.parse(String(init?.body)) as { payload: string }).payload) as { sub: string };
      const jwt = `jwt-${subjectOfAssertion.size}`;
      subjectOfAssertion.set(jwt, payload.sub);
      return new Response(JSON.stringify({ signedJwt: jwt }), { status: 200, headers: JSON_HEADERS });
    }
    const assertion = new URLSearchParams(String(init?.body)).get('assertion') ?? '';
    if (unreachableSubjects.has(subjectOfAssertion.get(assertion) ?? '')) {
      return new Response(JSON.stringify({ error: 'invalid_grant', error_description: 'x' }), { status: 400, headers: JSON_HEADERS });
    }
    return new Response(JSON.stringify({ access_token: 'google-access-token', expires_in: 3600 }), { status: 200, headers: JSON_HEADERS });
  };

  beforeAll(async () => {
    vi.stubGlobal('fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      if (!url.includes('googleapis.com')) return realFetch(input, init);
      return Promise.resolve(url.includes('/groups?') || url.endsWith('/aliases') ? new Response('{}', { status: 200, headers: JSON_HEADERS }) : notFound());
    });
    @Global()
    @Module({
      providers: [{ provide: GOOGLE_RUNTIME_OVERRIDES, useValue: { federatedToken: async () => 'federated', fetch: tokenFetch } }],
      exports: [GOOGLE_RUNTIME_OVERRIDES],
    })
    class OverridesModule {}
    harness = await startHarness([OverridesModule]);
    pool = harness.pool;
  }, 240_000);

  afterAll(async () => {
    await harness?.close();
    vi.stubGlobal('fetch', realFetch);
  });

  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session', 'password_reset_notice']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM slot_reservation');
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    unreachableSubjects.clear();
    hubAddress = testAddress('hub-wiring');
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const call = (cookie: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> =>
    fetch(`${harness.baseUrl}${path}`, { method, headers: { cookie, ...JSON_HEADERS, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const adminCookie = async (): Promise<string> => login((await seedAccount(pool, { role: 'admin', hubId: null })).account.address);

  it('PLAN-3/TK-53: GET /api/admin/hubs và GET /api/admin/reconciliation trả khác 501', async () => {
    await seedHub(pool, { address: hubAddress });
    const cookie = await adminCookie();

    const hubs = await call(cookie, 'GET', '/api/admin/hubs');
    expect(hubs.status).toBe(200);
    expect((await call(cookie, 'GET', '/api/admin/reconciliation')).status).not.toBe(501);
  });

  it('PLAN-3/TK-53: GET /api/admin/aliases/:id/steps có route, alias không tồn tại trả 404', async () => {
    const response = await call(await adminCookie(), 'GET', '/api/admin/aliases/00000000-0000-4000-8000-000000000000/steps');
    expect(response.status).toBe(404);
    expect(((await response.json()) as { code?: string }).code).toBe('NOT_FOUND');
  });

  it('PLAN-3/TK-53: POST /api/admin/announcements confirm=true trả khác 501 (người gửi đã nối), thiếu hộp thư liên kết thì 409', async () => {
    const hubId = await seedHub(pool, { address: hubAddress });
    await seedAccount(pool, { hubId });
    const response = await call(await adminCookie(), 'POST', '/api/admin/announcements', { subject: 'Tieu de', body: 'Noi dung', confirm: true });
    expect(response.status).toBe(409);
  });

  it('PLAN-3/TK-53: DELETE /api/admin/accounts/:id trả khác 501 và xóa được alias', async () => {
    const hubId = await seedHub(pool, { address: hubAddress });
    const alias = (await seedAccount(pool, { hubId })).account;
    await seedAccount(pool, { role: 'admin', hubId: null });
    const response = await call(await adminCookie(), 'DELETE', `/api/admin/accounts/${alias.id}`, undefined, { 'x-confirm-address': alias.address });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
  });

  it('PLAN-3/TK-53: POST /api/admin/aliases vẫn 501 vì chưa có WORKSPACE_PREPARER gọi Google thật (spec gap calendar và drive_folder)', async () => {
    const hubId = await seedHub(pool, { address: hubAddress });
    const response = await call(await adminCookie(), 'POST', '/api/admin/aliases', { address: testAddress('moi'), hub_id: hubId, display_name: 'Ten', password: PASSWORD });
    expect(response.status).toBe(501);
  });

  it('PLAN-3/TK-53: POST /api/admin/aliases/:id/retry vẫn 501 khi chưa có WORKSPACE_PREPARER (AliasResendService dựng bằng factory cùng điều kiện)', async () => {
    const hubId = await seedHub(pool, { address: hubAddress });
    const alias = (await seedAccount(pool, { hubId, state: 'setup_incomplete' })).account;
    const response = await call(await adminCookie(), 'POST', `/api/admin/aliases/${alias.id}/retry`, {});
    expect(response.status).toBe(501);
  });

  it('PLAN-3/TK-53: health chạy tay ghi dấu không truy cập được của hub khi mạo danh lỗi (applyDelegationResults)', async () => {
    const hubId = await seedHub(pool, { address: hubAddress });
    unreachableSubjects.add(hubAddress);
    const response = await call(await adminCookie(), 'POST', '/api/admin/health/delegation');
    expect(response.status).toBe(200);
    const { rows } = await pool.query<{ unreachable_since: Date | null }>('SELECT unreachable_since FROM hub WHERE id = $1', [hubId]);
    expect(rows[0]!.unreachable_since).not.toBeNull();
  });
});
