import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { DEFAULT_CALENDAR_BASE_URL } from '../../src/google/calendar.client';
import { GOOGLE_RUNTIME_OVERRIDES } from '../../src/google/google-runtime';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-16, DSN-2/API-09, RZ-19: POST /api/calendar/sync trên AppModule thật; token, Gmail và Calendar giả.
// Phần tìm kiếm của messages.list (q=...) do lớp fetch dưới đây trả, có cổng chặn để giữ lượt đồng bộ đang chạy.
const PASSWORD = 'Aa1!aaaa';
const JSON_HEADERS = { 'content-type': 'application/json' };
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8'));
const tokenFetch: typeof fetch = async (input) =>
  String(input).includes(':signJwt')
    ? new Response(JSON.stringify({ signedJwt: 'jwt' }), { status: 200, headers: JSON_HEADERS })
    : new Response(JSON.stringify({ access_token: 'google-access-token', expires_in: 3600 }), { status: 200, headers: JSON_HEADERS });

describe('POST /api/calendar/sync (PLAN-9/TK-16)', () => {
  const realFetch = globalThis.fetch;
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let harness: Harness;
  let searches: number;
  let gate: Promise<void>;
  let searchStatus: number;
  let n = 0;

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(gmailFake.baseUrl) && new URL(url).searchParams.has('q') && new URL(url).pathname.endsWith('/messages')) {
        searches += 1;
        await gate;
        const body = searchStatus === 200 ? { messages: [] } : { error: { code: searchStatus, message: 'denied', errors: [{ reason: 'forbidden' }] } };
        return new Response(JSON.stringify(body), { status: searchStatus, headers: JSON_HEADERS });
      }
      return realFetch(url.startsWith(`${DEFAULT_CALENDAR_BASE_URL}/calendar/`) ? calendarFake.baseUrl + url.slice(DEFAULT_CALENDAR_BASE_URL.length) : input, init);
    });
    @Global()
    @Module({
      providers: [{ provide: GOOGLE_RUNTIME_OVERRIDES, useValue: { federatedToken: async () => 'federated', fetch: tokenFetch, gmailBaseUrl: gmailFake.baseUrl } }],
      exports: [GOOGLE_RUNTIME_OVERRIDES],
    })
    class OverridesModule {}
    harness = await startHarness([OverridesModule]);
    await harness.pool.query(readFileSync(join(MIGRATIONS_DIR, '0041_calendar.sql'), 'utf8'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    vi.stubGlobal('fetch', realFetch);
    await calendarFake.stop();
    await gmailFake.stop();
  });
  beforeEach(() => {
    searches = 0;
    gate = Promise.resolve();
    searchStatus = 200;
  });

  async function login(role: 'alias' | 'admin' = 'alias'): Promise<string> {
    n += 1;
    const hubAddress = testAddress(`hub-sync-${Date.now()}-${n}`);
    const hubId = await seedHub(harness.pool, { address: hubAddress });
    const { account } = await seedAccount(harness.pool, { hubId, address: testAddress(`alias-sync-${Date.now()}-${n}`), password: PASSWORD, role });
    gmailFake.addMailbox(hubAddress);
    const response = await realFetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }

  const post = (cookie?: string): Promise<Response> =>
    realFetch(`${harness.baseUrl}/api/calendar/sync`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify((fixture('calendar-sync.request.json') as { body: unknown }).body),
    });

  it('SPEC-8/AC-56 hai kích hoạt cùng lúc: chỉ một lượt đồng bộ chạy, lượt kia nhận 409', async () => {
    const cookie = await login();
    let release!: () => void;
    gate = new Promise((resolve) => (release = resolve));
    const first = post(cookie);
    await vi.waitFor(() => expect(searches).toBe(1));
    const second = await post(cookie);
    expect(second.status).toBe(409);
    release();
    const done = await first;
    expect(done.status).toBe(200);
    expect(searches).toBe(1);
    // Lượt đã xong thì khóa được nhả: kích hoạt sau chạy bình thường.
    expect((await post(cookie)).status).toBe(200);
  });

  it('SPEC-8/AC-88 lượt đồng bộ xong: tóm tắt kèm indexLagNote true và syncedAt theo giờ công ty', async () => {
    const response = await post(await login());
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body.indexLagNote).toBe(true);
    expect(body.syncedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/);
  });

  it('DSN-2/API-09 phản hồi 200 cùng trường và kiểu với fixtures/calendar-sync.response.json', async () => {
    const expected = fixture('calendar-sync.response.json') as { status: number; body: Record<string, unknown> };
    const response = await post(await login());
    expect(response.status).toBe(expected.status);
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(Object.keys(expected.body).sort());
    for (const key of Object.keys(expected.body)) expect(typeof body[key], key).toBe(typeof expected.body[key]);
    expect(body).toMatchObject({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
  });

  it('SPEC-8/R-02 admin nhận 403, không có phiên nhận 401, trước mọi lời gọi Google', async () => {
    expect((await post(await login('admin'))).status).toBe(403);
    expect((await post()).status).toBe(401);
    expect(searches).toBe(0);
  });

  it('DSN-2/RZ-11 Google từ chối quyền (401, 403): lỗi có mã và câu báo, không phải 500', async () => {
    for (const status of [401, 403]) {
      searchStatus = status;
      const response = await post(await login());
      expect(response.status).toBe(502);
      const body = (await response.json()) as { code: string; details?: { message: string } };
      expect(body.code).toBe('CALENDAR_SYNC_DENIED');
      expect(body.details?.message).toBe('Chưa đồng bộ được lời mời. Hãy bấm Làm mới.');
    }
  });
});
