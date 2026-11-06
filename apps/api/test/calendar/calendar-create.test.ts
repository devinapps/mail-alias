import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { CalendarReadService } from '../../src/calendar/calendar-read.service';
import { CalendarWriteService } from '../../src/calendar/calendar-write.service';
import { CalendarMailer } from '../../src/calendar/mailer/calendar-mailer';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { CalendarClient } from '../../src/google/calendar.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-08, DSN-2/API-03: tạo sự kiện qua HTTP thật, PostgreSQL thật, máy chủ Calendar và Gmail giả.
const PASSWORD = 'Aa1!aaaa';
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
type Fixture = { status?: number; body: Record<string, unknown> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const request = fixture('calendar-create.request.json');
const created = fixture('calendar-create.response.json');
const partial = fixture('calendar-create.partial.response.json');
const noSendAs = fixture('calendar-create.no-send-as.response.json');
const invalid = fixture('calendar-create.invalid.response.json');
const meetFailed = fixture('calendar-create.meet-failed.response.json');
const meetRateLimited = fixture('calendar-create.meet-rate-limited.response.json');

const shape = (value: unknown): unknown => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.map(shape);
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value as object).map(([key, item]) => [key, shape(item)]).sort(([a], [b]) => String(a).localeCompare(String(b))));
  return typeof value;
};

// Lỗi đi qua bộ lọc chung (DSN-1/RZ-93): `code` của fixture, câu của fixture ở details.message.
const expectError = async (response: Response, expected: Fixture) => {
  expect(response.status).toBe(expected.status);
  const body = (await response.json()) as { code: string; details?: { message?: string } };
  expect(body.code).toBe(expected.body.code);
  expect(body.details?.message).toBe((expected.body.details as { message?: string } | undefined)?.message);
};

// Phần text/calendar (base64 đã giải, dòng đã mở gập) của một thư đã gửi.
const calendarPart = (raw: string): string => {
  const boundary = /multipart\/alternative; boundary="([^"]+)"/.exec(raw)![1]!; // SPEC-8/AC-15: phần alternative nằm trong multipart/mixed
  const chunk = raw.split(`--${boundary}`).find((part) => part.includes('Content-Type: text/calendar'))!;
  const body = chunk.slice(chunk.indexOf('\r\n\r\n') + 4);
  return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/\r\n[ \t]/g, '');
};

interface Alias {
  id: string;
  address: string;
  cookie: string;
}

describe('tạo sự kiện: POST /api/calendar/events (PLAN-9/TK-08)', () => {
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let read: CalendarReadService;
  let write: CalendarWriteService;
  let client: CalendarClient;
  let calendars: AliasCalendarService;
  let hubAddress: string;
  let a: Alias;
  let sequence = 0;
  const GUEST = 'khach@example.com';

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0041_calendar.sql'), 'utf8'));
    read = harness.app.get(CalendarReadService);
    write = harness.app.get(CalendarWriteService);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await calendarFake.stop();
    await gmailFake.stop();
  });
  beforeEach(async () => {
    calendarFake.reset();
    gmailFake.reset();
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: calendarFake.baseUrl });
    calendars = new AliasCalendarService(new AliasCalendarRepository(pool), client, { company: { timezone: COMPANY_TZ } });
    const config = { company: { timezone: COMPANY_TZ } };
    Object.assign(read as object, { client, calendars, config });
    const mailer = new CalendarMailer(new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmailFake.baseUrl }));
    Object.assign(write as object, { client, calendars, mailer, config, meetWaitMs: 10_000, meetPollMs: 20 });
    hubAddress = testAddress(`hub-${(sequence += 1)}-${Date.now()}`);
    const hubId = await seedHub(pool, { address: hubAddress });
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`alias-a-${sequence}-${Date.now()}`), password: PASSWORD });
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    a = { id: account.id, address: account.address, cookie: (login.headers.get('set-cookie') ?? '').split(';')[0]! };
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);
  });

  const post = (body: Record<string, unknown>) =>
    fetch(`${harness.baseUrl}/api/calendar/events`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: a.cookie }, body: JSON.stringify(body) });
  const base = (overrides: Record<string, unknown> = {}) => ({ ...request.body, addMeet: false, guests: [], ...overrides });
  const writes = () => calendarFake.calls.filter((call) => call.method !== 'GET');
  const sent = () => gmailFake.mailbox(hubAddress).sent;

  it('SPEC-8/AC-10 form tạo sự kiện; lưu khi tiêu đề trống: báo thiếu tiêu đề; không lưu', async () => {
    for (const title of ['', '   ']) {
      const response = await post(base({ title }));
      expect(response.status).toBe(422);
      const body = (await response.json()) as { code: string; details?: { message?: string } };
      expect(body.code).toBe('INVALID_EVENT');
      expect(body.details?.message).toBe('Thiếu tiêu đề');
    }
    expect(writes()).toEqual([]);
  });

  it('SPEC-8/AC-11 form tạo sự kiện, start 10:00, end 09:59; lưu: báo end trước start; không lưu', async () => {
    const response = await post(base({ start: '2026-11-12T10:00:00+07:00', end: '2026-11-12T09:59:00+07:00', guests: [GUEST] }));
    await expectError(response, invalid);
    expect(writes()).toEqual([]);
    expect(sent()).toHaveLength(0);
  });

  it('SPEC-8/AC-12 form tạo sự kiện, start 10:00, end 10:00; lưu: sự kiện được lưu', async () => {
    const response = await post(base({ start: '2026-11-12T10:00:00+07:00', end: '2026-11-12T10:00:00+07:00' }));
    expect(response.status).toBe(201);
    const body = (await response.json()) as { event: { id: string; start: string; end: string }; outcome: string };
    expect(body.outcome).toBe('no_guests');
    expect([body.event.start, body.event.end]).toEqual(['2026-11-12T10:00:00+07:00', '2026-11-12T10:00:00+07:00']);
    expect(calendarFake.callCount('events.insert')).toBe(1);
    const list = (await (await fetch(`${harness.baseUrl}/api/calendar/events?from=2026-11-12&to=2026-11-12`, { headers: { cookie: a.cookie } })).json()) as { events: { id: string }[] };
    expect(list.events.map((event) => event.id)).toEqual([body.event.id]);
  });

  it('SPEC-8/AC-43 A tạo sự kiện hằng tuần 4 lần có 1 khách; lưu: lịch có 4 lần; khách nhận 1 lời mời cho cả chuỗi', async () => {
    const response = await post(base({ recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4', guests: [GUEST] }));
    expect(response.status).toBe(201);
    expect(((await response.json()) as { outcome: string }).outcome).toBe('sent');

    const list = (await (await fetch(`${harness.baseUrl}/api/calendar/events?from=2026-11-12&to=2026-12-20`, { headers: { cookie: a.cookie } })).json()) as { events: { start: string }[] };
    expect(list.events.map((event) => event.start)).toEqual(['2026-11-12T10:00:00+07:00', '2026-11-19T10:00:00+07:00', '2026-11-26T10:00:00+07:00', '2026-12-03T10:00:00+07:00']);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]!.raw).toContain(`To: ${GUEST}`);
    // DSN-2/DM-08: danh sách khách app giữ cho cả chuỗi, địa chỉ lower().
    const rows = await pool.query<{ address: string }>('SELECT address FROM event_guest WHERE account_id = $1', [a.id]);
    expect(rows.rows.map((row) => row.address)).toEqual([GUEST]);
  });

  it('SPEC-8/AC-57 A tạo sự kiện có chọn Meet và 1 khách; lưu: sự kiện có link meet.google.com; lời mời có link đúng một lần trong mô tả', async () => {
    const response = await post(base({ addMeet: true, guests: [GUEST] }));
    expect(response.status).toBe(201);
    const body = (await response.json()) as { event: { id: string; hasMeet: boolean }; outcome: string };
    expect(body.event.hasMeet).toBe(true);
    expect(body.outcome).toBe('sent');
    const detail = (await (await fetch(`${harness.baseUrl}/api/calendar/events/${body.event.id}`, { headers: { cookie: a.cookie } })).json()) as { meet: { joinUrl: string } };
    expect(detail.meet.joinUrl).toMatch(/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/);

    expect(sent()).toHaveLength(1);
    const description = calendarPart(sent()[0]!.raw).split('\r\n').find((line) => line.startsWith('DESCRIPTION:'))!;
    expect(description.split(detail.meet.joinUrl).length - 1).toBe(1);
  });

  it('SPEC-8/AC-58 Google không trả link Meet; A tạo sự kiện có Meet: không lời mời nào được gửi; người dùng được báo kèm thử lại', async () => {
    calendarFake.meetPendingReads = Infinity;
    Object.assign(write as object, { meetWaitMs: 300 });

    const response = await post(base({ addMeet: true, guests: [GUEST] }));

    await expectError(response, meetFailed);
    expect(sent()).toHaveLength(0);
    // DSN-2/RZ-20: sự kiện vừa tạo bị xóa để thử lại không sinh sự kiện trùng.
    expect(calendarFake.callCount('events.delete')).toBe(1);
    const list = (await (await fetch(`${harness.baseUrl}/api/calendar/events?from=2026-11-12&to=2026-11-12`, { headers: { cookie: a.cookie } })).json()) as { events: unknown[] };
    expect(list.events).toEqual([]);
    expect((await pool.query('SELECT 1 FROM event_guest WHERE account_id = $1', [a.id])).rowCount).toBe(0);
  });

  it('SPEC-8/AC-81 Google trả Meet ở trạng thái chờ, chưa có link; A tạo sự kiện có Meet và 1 khách: không gửi khi link còn chờ; không báo thành công trước khi đọc lại được link', async () => {
    calendarFake.meetPendingReads = 3;

    const response = await post(base({ addMeet: true, guests: [GUEST] }));

    expect(response.status).toBe(201);
    const body = (await response.json()) as { event: { hasMeet: boolean }; outcome: string };
    expect(body).toMatchObject({ event: { hasMeet: true }, outcome: 'sent' });
    // Ba lần đọc lại còn pending rồi mới có link; thư mang link thật nên chỉ đi sau khi đọc được link.
    expect(calendarFake.callCount('events.get')).toBeGreaterThanOrEqual(4);
    expect(sent()).toHaveLength(1);
    expect(calendarPart(sent()[0]!.raw)).toMatch(/https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/);
  });

  it('SPEC-8/AC-84 múi giờ công ty Europe/Berlin; A tạo sự kiện 09:00 ngày 23/10/2026 và 09:00 ngày 26/10/2026: cả hai hiện 09:00', async () => {
    const berlin = { company: { timezone: 'Europe/Berlin' } };
    Object.assign(read as object, { config: berlin });
    Object.assign(write as object, { config: berlin });

    const first = (await (await post(base({ start: '2026-10-23T09:00:00+02:00', end: '2026-10-23T10:00:00+02:00' }))).json()) as { event: { start: string } };
    const second = (await (await post(base({ start: '2026-10-26T09:00:00+01:00', end: '2026-10-26T10:00:00+01:00' }))).json()) as { event: { start: string } };

    expect(first.event.start).toBe('2026-10-23T09:00:00+02:00');
    expect(second.event.start).toBe('2026-10-26T09:00:00+01:00');
    // SPEC-8/R-14: Google nhận timeZone công ty rõ ở mọi lệnh ghi.
    for (const call of calendarFake.calls.filter((c) => c.operation === 'events.insert')) {
      expect((call.body as { start: { timeZone: string } }).start.timeZone).toBe('Europe/Berlin');
    }
    const list = (await (await fetch(`${harness.baseUrl}/api/calendar/events?from=2026-10-23&to=2026-10-26`, { headers: { cookie: a.cookie } })).json()) as { events: { start: string }[] };
    expect(list.events.map((event) => event.start.slice(11, 16))).toEqual(['09:00', '09:00']);
  });

  it('DSN-2/API-03 contract: fixtures/calendar-create.request.json trả đúng fixtures/calendar-create.response.json; organizer là alias, Google không gửi gì', async () => {
    const response = await post(request.body);

    expect(response.status).toBe(created.status);
    const body = (await response.json()) as { event: Record<string, unknown> };
    expect(shape(body)).toEqual(shape(created.body));
    expect(body).toEqual({ ...created.body, event: { ...(created.body.event as object), id: body.event.id } });
    const insert = calendarFake.calls.find((call) => call.operation === 'events.insert')!;
    expect(insert.query.sendUpdates).toBe('none');
    // SPEC-8/R-04, DSN-2/DM-07.
    expect((insert.body as { extendedProperties: { private: { organizer: string } } }).extendedProperties.private.organizer).toBe(a.address);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]!.raw.toLowerCase()).not.toContain(hubAddress.toLowerCase());
  });

  it('DSN-2/API-03 contract: thư gửi lỗi trả fixtures/calendar-create.partial.response.json, sự kiện vẫn lưu', async () => {
    gmailFake.failNext('messages.send', { status: 400 });

    const response = await post(request.body);

    expect(response.status).toBe(partial.status);
    const body = (await response.json()) as { event: Record<string, unknown> };
    expect(shape(body)).toEqual(shape(partial.body));
    expect(body).toEqual({ ...partial.body, event: { ...(partial.body.event as object), id: body.event.id } });
    expect(calendarFake.callCount('events.delete')).toBe(0);
  });

  it('DSN-2/API-03 contract: alias không có send-as trả fixtures/calendar-create.no-send-as.response.json, không ghi Google', async () => {
    gmailFake.mailbox(hubAddress).setSendAs([]);

    await expectError(await post(request.body), noSendAs);

    expect(writes()).toEqual([]);
    expect(sent()).toHaveLength(0);
  });

  it('DSN-2/API-03 contract: Google giới hạn Meet trả fixtures/calendar-create.meet-rate-limited.response.json, không giữ gì', async () => {
    calendarFake.failNext('events.insert', { status: 403, reason: 'rateLimitExceeded' });

    await expectError(await post(request.body), meetRateLimited);

    expect(sent()).toHaveLength(0);
    const list = (await (await fetch(`${harness.baseUrl}/api/calendar/events?from=2026-11-12&to=2026-11-12`, { headers: { cookie: a.cookie } })).json()) as { events: unknown[] };
    expect(list.events).toEqual([]);
  });
});
