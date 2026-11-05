import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { CalendarController } from '../../src/calendar/calendar.controller';
import { CalendarReadService } from '../../src/calendar/calendar-read.service';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { CalendarClient } from '../../src/google/calendar.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-15, DSN-2/API-08, RZ-20, RZ-21: thêm và gỡ Meet qua HTTP thật, PostgreSQL thật, Calendar giả.
const PASSWORD = 'Aa1!aaaa';
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const MEET = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
type Fixture = { status: number; body: Record<string, unknown>; method?: string; params?: Record<string, string> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const meetRequest = fixture('calendar-meet.request.json');
const meetResponse = fixture('calendar-meet.response.json');

interface Alias {
  id: string;
  address: string;
  cookie: string;
}

describe('Meet của sự kiện: PUT, DELETE /api/calendar/events/:id/meet (PLAN-9/TK-15)', () => {
  const calendarFake = new FakeCalendar();
  let harness: Harness;
  let pool: Pool;
  let read: CalendarReadService;
  let meets: object;
  let client: CalendarClient;
  let calendars: AliasCalendarService;
  let hubAddress: string;
  let a: Alias;
  let sequence = 0;
  const ORGANIZER = 'sep@ngoai.example';

  beforeAll(async () => {
    await calendarFake.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0041_calendar.sql'), 'utf8'));
    read = harness.app.get(CalendarReadService);
    meets = (harness.app.get(CalendarController) as unknown as { meets: object }).meets;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await calendarFake.stop();
  });
  beforeEach(async () => {
    calendarFake.reset();
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: calendarFake.baseUrl });
    calendars = new AliasCalendarService(new AliasCalendarRepository(pool), client, { company: { timezone: COMPANY_TZ } });
    const config = { company: { timezone: COMPANY_TZ } };
    Object.assign(read as object, { client, calendars, config });
    Object.assign(meets ?? {}, { client, meetWaitMs: 10_000, meetPollMs: 20 });
    hubAddress = testAddress(`hub-meet${(sequence += 1)}-${Date.now()}`);
    const hubId = await seedHub(pool, { address: hubAddress });
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`alias-a-${sequence}-${Date.now()}`), password: PASSWORD });
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    a = { id: account.id, address: account.address, cookie: (login.headers.get('set-cookie') ?? '').split(';')[0]! };
  });

  const ref = () => ({ flow: GOOGLE_FLOW.hub, mailbox: hubAddress });
  const stored = (calendarId: string, id: string) => calendarFake.calendar(calendarId)!.events.get(id) as unknown as { resource: Record<string, unknown>; conference?: unknown };
  const call = (method: 'PUT' | 'DELETE', id: string) => fetch(`${harness.baseUrl}/api/calendar/events/${id}/meet`, { method, headers: { cookie: a.cookie } });
  const detail = async (id: string) =>
    (await (await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).json()) as { organizer: string; isOrganizer: boolean; meet: { joinUrl: string; source: string } | null };

  // Sự kiện A tổ chức, như đường tạo của TK-08 (organizer và meetRemovals ở extendedProperties.private).
  async function seedOwn(options: { id?: string; meet?: boolean } = {}) {
    const { calendarId } = await calendars.ensure(a.id);
    const created = await client.insertEvent(
      ref(),
      calendarId,
      {
        ...(options.id ? { id: options.id } : {}),
        summary: 'Họp nhóm',
        start: { dateTime: '2026-11-12T10:00:00+07:00' },
        end: { dateTime: '2026-11-12T11:00:00+07:00' },
        extendedProperties: { private: { organizer: a.address, ...(options.meet ? { meetRemovals: '0' } : {}) } },
        ...(options.meet ? { conferenceData: { createRequest: { requestId: 'seed-request', conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
      },
      { timeZone: COMPANY_TZ },
    );
    return { calendarId, id: created.id };
  }

  it('SPEC-8/AC-59 Sự kiện của A đã có link Meet; A bấm thêm Meet: trả lại link đang có, không tạo cuộc họp mới', async () => {
    const { calendarId, id } = await seedOwn({ meet: true });
    const before = (await detail(id)).meet!.joinUrl;
    const patches = calendarFake.callCount('events.patch');

    const response = await call('PUT', id);

    expect(response.status).toBe(200);
    const body = (await response.json()) as { meet: { joinUrl: string } };
    expect(body.meet.joinUrl).toBe(before);
    expect(calendarFake.callCount('events.patch')).toBe(patches);
    expect(stored(calendarId, id).conference).toEqual({ requestId: 'seed-request' });
  });

  it('SPEC-8/AC-60 Google từ chối tạo Meet vì giới hạn tần suất; A thêm Meet vào sự kiện: người dùng thấy lời nhắc chờ một phút rồi thử lại; sự kiện không đổi', async () => {
    const { calendarId, id } = await seedOwn();
    const before = structuredClone(stored(calendarId, id).resource);
    calendarFake.failNext('events.patch', { status: 403, reason: 'rateLimitExceeded' });

    const response = await call('PUT', id);

    expect(response.status).toBe(429);
    const body = (await response.json()) as { code: string; details?: { message?: string } };
    expect(body.details?.message).toBe('Chờ một phút rồi thử lại');
    expect(stored(calendarId, id).resource).toEqual(before);
    expect(stored(calendarId, id).conference).toBeUndefined();
    expect((await detail(id)).meet).toBeNull();
  });

  it('SPEC-8/AC-61 Sự kiện của A có Meet; A gỡ Meet: sau gỡ, đọc lại không còn cuộc họp; thêm lại tạo cuộc họp mới', async () => {
    const { calendarId, id } = await seedOwn();
    const added = (await (await call('PUT', id)).json()) as { meet: { joinUrl: string } };
    expect(added.meet.joinUrl).toMatch(MEET);

    const removed = await call('DELETE', id);

    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ meet: null });
    expect(stored(calendarId, id).conference).toBeUndefined();
    expect((await detail(id)).meet).toBeNull();
    expect((stored(calendarId, id).resource.extendedProperties as { private: Record<string, string> }).private).toEqual({ organizer: a.address, meetRemovals: '1' });
    // DSN-2/RZ-20: requestId đổi theo số lần gỡ, nên thêm lại là cuộc họp mới.
    const again = (await (await call('PUT', id)).json()) as { meet: { joinUrl: string } };
    expect(again.meet.joinUrl).toMatch(MEET);
    expect(again.meet.joinUrl).not.toBe(added.meet.joinUrl);
  });

  it('SPEC-8/AC-62 Lời mời có link Meet của người tổ chức; A đồng bộ và mở sự kiện: cùng link đó và cùng người tổ chức; không có nút thêm Meet', async () => {
    const { calendarId } = await calendars.ensure(a.id);
    const link = 'https://meet.google.com/abc-defg-hij';
    const imported = await client.importEvent(
      ref(),
      calendarId,
      {
        iCalUID: 'loi-moi-ac62@ngoai.example',
        summary: 'Họp đối tác',
        start: { dateTime: '2026-11-12T10:00:00+07:00' },
        end: { dateTime: '2026-11-12T11:00:00+07:00' },
        organizer: { email: ORGANIZER },
      },
      { timeZone: COMPANY_TZ },
    );
    stored(calendarId, imported.id).resource.conferenceData = { conferenceId: 'abc-defg-hij', entryPoints: [{ entryPointType: 'video', uri: link }] };
    stored(calendarId, imported.id).resource.organizer = { email: ORGANIZER };

    const opened = await detail(imported.id);
    expect(opened.meet?.joinUrl).toBe(link);
    expect(opened.organizer).toBe(ORGANIZER);
    expect(opened.isOrganizer).toBe(false);
    const patches = calendarFake.callCount('events.patch');
    expect((await call('PUT', imported.id)).status).toBe(403);
    expect((await call('DELETE', imported.id)).status).toBe(403);
    expect(calendarFake.callCount('events.patch')).toBe(patches);
    expect((await detail(imported.id)).meet?.joinUrl).toBe(link);
  });

  it('SPEC-8/R-22 sự kiện đã hủy hay không thuộc alias: 404, không gọi patch', async () => {
    const { calendarId, id } = await seedOwn();
    stored(calendarId, id).resource.status = 'cancelled';
    expect((await call('PUT', id)).status).toBe(404);
    expect((await call('PUT', 'khongcosukien')).status).toBe(404);
    expect(calendarFake.callCount('events.patch')).toBe(0);
  });

  it('SPEC-8/R-20 link còn chờ quá thời gian đọc lại: 502', async () => {
    const { id } = await seedOwn();
    calendarFake.meetPendingReads = Infinity;
    Object.assign(meets, { meetWaitMs: 200 });
    expect((await call('PUT', id)).status).toBe(502);
  });

  it('DSN-2/API-08 contract: request fixtures/calendar-meet.request.json trả fixtures/calendar-meet.response.json', async () => {
    const { calendarId, id } = await seedOwn({ id: meetRequest.params!.id });
    stored(calendarId, id).resource.conferenceData = {
      conferenceId: 'abc-defg-hij',
      entryPoints: [
        { entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' },
        { entryPointType: 'phone', uri: 'tel:+84-28-1234-5678', pin: '123' },
      ],
    };

    const response = await call(meetRequest.method as 'PUT', id);

    expect(id).toBe(meetRequest.params!.id);
    expect(response.status).toBe(meetResponse.status);
    expect(await response.json()).toEqual(meetResponse.body);
  });
});
