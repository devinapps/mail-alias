import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CalendarWriteService } from '../../src/calendar/calendar-write.service';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { DEFAULT_CALENDAR_BASE_URL } from '../../src/google/calendar.client';
import { GOOGLE_RUNTIME_OVERRIDES } from '../../src/google/google-runtime';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-27, DSN-2/CMP-07, DSN-2/API-03: AppModule thật với module Google thật (GoogleModule.registerFromConfig); chỉ token, Calendar và Gmail là giả.
// CalendarWriteService phải nhận GmailMailClient và GoogleAuthService thật của ứng dụng, không tự thay mailer.
const PASSWORD = 'Aa1!aaaa';
const JSON_HEADERS = { 'content-type': 'application/json' };
const tokenFetch: typeof fetch = async (input) =>
  String(input).includes(':signJwt')
    ? new Response(JSON.stringify({ signedJwt: 'jwt' }), { status: 200, headers: JSON_HEADERS })
    : new Response(JSON.stringify({ access_token: 'google-access-token', expires_in: 3600 }), { status: 200, headers: JSON_HEADERS });

describe('nối CalendarModule vào AppModule (PLAN-9/TK-27)', () => {
  const realFetch = globalThis.fetch;
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let harness: Harness;

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    // CalendarClient thật gọi Google mặc định; chuyển về máy chủ Calendar giả.
    vi.stubGlobal('fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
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

  it('DSN-2/CMP-07 CalendarWriteService của AppModule có mailer (GmailMailClient thật của ứng dụng)', () => {
    const write = harness.app.get(CalendarWriteService);
    expect((write as unknown as { mailer?: unknown }).mailer).toBeDefined();
  });

  it('DSN-2/API-03 POST /api/calendar/events có một khách không trả 503 khi Google là giả', async () => {
    const hubAddress = testAddress(`hub-wiring-${Date.now()}`);
    const hubId = await seedHub(harness.pool, { address: hubAddress });
    const { account } = await seedAccount(harness.pool, { hubId, address: testAddress(`alias-wiring-${Date.now()}`), password: PASSWORD });
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: account.address, verificationStatus: 'accepted' }]);
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;

    const response = await fetch(`${harness.baseUrl}/api/calendar/events`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, cookie },
      body: JSON.stringify({ title: 'Họp', start: '2026-11-12T10:00:00+07:00', end: '2026-11-12T11:00:00+07:00', allDay: false, location: null, description: null, recurrence: null, addMeet: false, guests: ['khach@example.com'] }),
    });

    expect(response.status, await response.clone().text()).not.toBe(503);
    expect(response.status).toBe(201);
    expect(gmailFake.mailbox(hubAddress).sent).toHaveLength(1);
  });
});
