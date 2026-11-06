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
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-09, DSN-2/API-04, API-05: sửa và hủy qua HTTP thật, PostgreSQL thật, máy chủ Calendar và Gmail giả.
const PASSWORD = 'Aa1!aaaa';
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
type Fixture = { status?: number; body: Record<string, unknown>; query?: Record<string, string> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const createRequest = fixture('calendar-create.request.json');
const updateRequest = fixture('calendar-update.request.json');
const updated = fixture('calendar-update.response.json');
const forbidden = fixture('calendar-update.forbidden.response.json');
const cancelRequest = fixture('calendar-cancel.request.json');
const cancelled = fixture('calendar-cancel.response.json');

// Phần text/calendar (base64 đã giải, dòng đã mở gập) của một thư đã gửi.
const calendarPart = (raw: string): string => {
  const boundary = /multipart\/alternative; boundary="([^"]+)"/.exec(raw)![1]!; // SPEC-8/AC-15: phần alternative nằm trong multipart/mixed
  const chunk = raw.split(`--${boundary}`).find((part) => part.includes('Content-Type: text/calendar'))!;
  const body = chunk.slice(chunk.indexOf('\r\n\r\n') + 4);
  return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/\r\n[ \t]/g, '');
};
const header = (raw: string, name: string): string => new RegExp(`^${name}: (.*)$`, 'm').exec(raw)?.[1] ?? '';
const line = (ics: string, name: string): string | undefined => ics.split('\r\n').find((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));

interface Alias {
  id: string;
  address: string;
  cookie: string;
}

describe('sửa và hủy sự kiện: PATCH, DELETE /api/calendar/events/:id (PLAN-9/TK-09)', () => {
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
  const K1 = 'k1@example.com';
  const K2 = 'k2@example.com';
  const K3 = 'k3@example.com';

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

  const headers = () => ({ 'content-type': 'application/json', cookie: a.cookie });
  const create = async (overrides: Record<string, unknown> = {}): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/calendar/events`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ ...createRequest.body, title: 'Weekly sync', addMeet: false, ...overrides }),
    });
    expect(response.status).toBe(201);
    return ((await response.json()) as { event: { id: string } }).event.id;
  };
  const patch = (id: string, scope: string, body: Record<string, unknown>) =>
    fetch(`${harness.baseUrl}/api/calendar/events/${id}?scope=${scope}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(body) });
  const cancel = (id: string, scope: string) => fetch(`${harness.baseUrl}/api/calendar/events/${id}?scope=${scope}`, { method: 'DELETE', headers: headers() });
  const list = async (from: string, to: string) =>
    ((await (await fetch(`${harness.baseUrl}/api/calendar/events?from=${from}&to=${to}`, { headers: { cookie: a.cookie } })).json()) as { events: { id: string; start: string }[] }).events;
  const sent = () => gmailFake.mailbox(hubAddress).sent;
  const sentTo = (to: string) => sent().filter((mail) => header(mail.raw, 'To') === to);
  const writes = () => calendarFake.calls.filter((call) => call.method !== 'GET');

  // Sự kiện E trên lịch của A do người ngoài tổ chức, A là khách.
  const foreignEvent = async (): Promise<string> => {
    const { calendarId } = await calendars.ensure(a.id);
    const event = await client.insertEvent(
      { flow: GOOGLE_FLOW.hub, mailbox: hubAddress },
      calendarId,
      {
        summary: 'Họp đối tác',
        start: { dateTime: '2026-11-12T10:00:00+07:00' },
        end: { dateTime: '2026-11-12T11:00:00+07:00' },
        organizer: { email: 'ngoai@example.com' },
        attendees: [{ email: calendarId, responseStatus: 'needsAction' }],
      },
      { timeZone: COMPANY_TZ },
    );
    await pool.query('INSERT INTO event_guest (account_id, ical_uid, address) VALUES ($1, $2, $3), ($1, $2, $4)', [a.id, event.iCalUID, a.address.toLowerCase(), K1]);
    return event.id;
  };

  it('SPEC-8/AC-07 E do người ngoài tổ chức, A là khách; A gửi sửa hoặc hủy E thẳng tới backend: bị từ chối, không thư nào được gửi', async () => {
    const id = await foreignEvent();
    const before = writes().length;

    const edit = await patch(id, 'all', updateRequest.body);
    expect(edit.status).toBe(forbidden.status);
    expect(((await edit.json()) as { code: string }).code).toBe(forbidden.body.code);
    const drop = await cancel(id, 'all');
    expect(drop.status).toBe(forbidden.status);
    expect(((await drop.json()) as { code: string }).code).toBe(forbidden.body.code);

    expect(writes().length).toBe(before);
    expect(sent()).toHaveLength(0);
  });

  it('SPEC-8/AC-08 E do A tổ chức; A gửi đổi người tổ chức và câu trả lời của khách khác: người tổ chức và các câu trả lời giữ nguyên', async () => {
    const id = await create({ guests: [K1] });

    const response = await patch(id, 'all', {
      title: 'Weekly sync 2',
      organizer: 'khac@example.com',
      attendees: [{ email: K1, responseStatus: 'accepted' }],
      guests: [{ address: K1, response: 'accepted' }].map((guest) => guest.address),
    });

    expect(response.status).toBe(200);
    const detail = (await (await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).json()) as {
      title: string;
      organizer: string;
      isOrganizer: boolean;
      guests: { address: string; response: string }[];
    };
    expect(detail.title).toBe('Weekly sync 2');
    expect(detail.organizer).toBe(a.address);
    expect(detail.isOrganizer).toBe(true);
    expect(detail.guests).toEqual([{ address: K1, response: 'needsAction' }]);
    const sentPatch = calendarFake.calls.find((call) => call.operation === 'events.patch')!.body as Record<string, unknown>;
    expect(sentPatch).not.toHaveProperty('organizer');
    expect(sentPatch).not.toHaveProperty('attendees');
  });

  it('SPEC-8/AC-16 sự kiện của A có K1, K2; A bỏ K2, thêm K3, đổi giờ: K1 nhận "Updated:" giờ mới; K3 nhận lời mời; K2 nhận "Cancelled:" và không nhận gì sau đó', async () => {
    const id = await create({ guests: [K1, K2] });
    gmailFake.reset();
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);

    const response = await patch(id, 'all', { guests: [K1, K3], start: '2026-11-12T14:00:00+07:00', end: '2026-11-12T15:00:00+07:00' });

    expect(response.status).toBe(200);
    expect(((await response.json()) as { outcome: string }).outcome).toBe('sent');
    expect(sentTo(K1)).toHaveLength(1);
    expect(header(sentTo(K1)[0]!.raw, 'Subject')).toBe('Updated: Weekly sync');
    expect(line(calendarPart(sentTo(K1)[0]!.raw), 'DTSTART')).toBe('DTSTART:20261112T070000Z');
    expect(sentTo(K3)).toHaveLength(1);
    expect(header(sentTo(K3)[0]!.raw, 'Subject')).toBe('Invitation: Weekly sync');
    expect(line(calendarPart(sentTo(K3)[0]!.raw), 'METHOD')).toBe('METHOD:REQUEST');
    expect(sentTo(K2)).toHaveLength(1);
    expect(header(sentTo(K2)[0]!.raw, 'Subject')).toBe('Cancelled: Weekly sync');
    expect(line(calendarPart(sentTo(K2)[0]!.raw), 'METHOD')).toBe('METHOD:CANCEL');

    // Sau đó: sửa lần nữa rồi hủy; K2 không nhận gì thêm.
    expect((await patch(id, 'all', { title: 'Weekly sync 3' })).status).toBe(200);
    expect((await cancel(id, 'all')).status).toBe(200);
    expect(sentTo(K2)).toHaveLength(1);
    const rows = await pool.query<{ address: string }>('SELECT address FROM event_guest WHERE account_id = $1 ORDER BY address', [a.id]);
    expect(rows.rows.map((row) => row.address)).toEqual([K1, K3]);
  });

  it('SPEC-8/AC-18 sự kiện có 3 khách; A bấm hủy: sau xác nhận 3 khách nhận "Cancelled:" và sự kiện biến khỏi mọi view', async () => {
    const id = await create({ guests: [K1, K2, K3] });
    gmailFake.reset();
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);

    const response = await cancel(id, 'all');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'sent' });
    expect(sent().map((mail) => header(mail.raw, 'To')).sort()).toEqual([K1, K2, K3]);
    for (const mail of sent()) expect(header(mail.raw, 'Subject')).toBe('Cancelled: Weekly sync');
    expect(calendarFake.callCount('events.delete')).toBe(1);
    expect(await list('2026-11-01', '2026-12-12')).toEqual([]);
    expect((await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).status).toBe(404);
  });

  it('DSN-2/API-05 gửi thư hủy lỗi: trả partial, sự kiện chưa bị gỡ (giữ khách cho lần gửi lại, PLAN-9/TK-10)', async () => {
    const id = await create({ guests: [K1] });
    gmailFake.failNext('messages.send', { status: 400 });

    const response = await cancel(id, 'all');

    expect(response.status).toBe(200);
    expect(((await response.json()) as { outcome: string }).outcome).toBe('partial');
    expect(calendarFake.callCount('events.delete')).toBe(0);
  });

  it('SPEC-8/AC-19 sự kiện đã hủy; A gửi hủy lần nữa: trả thành công, không thư nào được gửi', async () => {
    const id = await create({ guests: [K1] });
    expect((await cancel(id, 'all')).status).toBe(200);
    const mails = sent().length;

    const again = await cancel(id, 'all');

    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ outcome: 'already_cancelled' });
    expect(sent()).toHaveLength(mails);
    expect(calendarFake.callCount('events.delete')).toBe(1);
  });

  it('SPEC-8/AC-44 chuỗi của A có 1 khách; A hủy riêng lần thứ 2: khách nhận thư hủy chỉ cho ngày đó', async () => {
    await create({ guests: [K1], recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' });
    const before = await list('2026-11-12', '2026-12-10');
    gmailFake.reset();
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);

    const response = await cancel(before[1]!.id, 'this');

    expect(response.status).toBe(200);
    expect(sent()).toHaveLength(1);
    const ics = calendarPart(sent()[0]!.raw);
    expect(line(ics, 'METHOD')).toBe('METHOD:CANCEL');
    expect(line(ics, 'RECURRENCE-ID')).toBe('RECURRENCE-ID:20261119T030000Z');
    expect((await list('2026-11-12', '2026-12-10')).map((event) => event.start)).toEqual(['2026-11-12T10:00:00+07:00', '2026-11-26T10:00:00+07:00', '2026-12-03T10:00:00+07:00']);
  });

  it('SPEC-8/AC-82 chuỗi hằng tuần 4 lần của A có 1 khách; A sửa giờ, chọn "lần này" cho lần 2: chỉ lần 2 đổi giờ; khách nhận cập nhật cho lần 2', async () => {
    await create({ guests: [K1], recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' });
    const before = await list('2026-11-12', '2026-12-10');
    gmailFake.reset();
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);

    const response = await patch(before[1]!.id, 'this', { start: '2026-11-19T14:00:00+07:00', end: '2026-11-19T15:00:00+07:00' });

    expect(response.status).toBe(200);
    expect((await list('2026-11-12', '2026-12-10')).map((event) => event.start)).toEqual([
      '2026-11-12T10:00:00+07:00',
      '2026-11-19T14:00:00+07:00',
      '2026-11-26T10:00:00+07:00',
      '2026-12-03T10:00:00+07:00',
    ]);
    expect(sentTo(K1)).toHaveLength(1);
    const ics = calendarPart(sentTo(K1)[0]!.raw);
    expect(header(sentTo(K1)[0]!.raw, 'Subject')).toBe('Updated: Weekly sync');
    expect(line(ics, 'RECURRENCE-ID')).toBe('RECURRENCE-ID:20261119T030000Z');
    expect(line(ics, 'DTSTART')).toBe('DTSTART:20261119T070000Z');
  });

  it('SPEC-8/AC-83 chuỗi hằng tuần 4 lần của A có 1 khách; A sửa giờ, chọn "mọi lần": cả 4 lần đổi giờ; khách nhận một cập nhật cho chuỗi', async () => {
    await create({ guests: [K1], recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' });
    const before = await list('2026-11-12', '2026-12-10');
    gmailFake.reset();
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);

    // Sửa từ lần thứ 2 với "mọi lần": cùng độ dời áp cho cả chuỗi.
    const response = await patch(before[1]!.id, 'all', { start: '2026-11-19T14:00:00+07:00', end: '2026-11-19T15:00:00+07:00' });

    expect(response.status).toBe(200);
    expect((await list('2026-11-12', '2026-12-10')).map((event) => event.start)).toEqual([
      '2026-11-12T14:00:00+07:00',
      '2026-11-19T14:00:00+07:00',
      '2026-11-26T14:00:00+07:00',
      '2026-12-03T14:00:00+07:00',
    ]);
    expect(sentTo(K1)).toHaveLength(1);
    const ics = calendarPart(sentTo(K1)[0]!.raw);
    expect(line(ics, 'RECURRENCE-ID')).toBeUndefined();
    expect(line(ics, 'DTSTART')).toBe('DTSTART:20261112T070000Z');
  });

  it('DSN-2/API-04 contract: fixtures/calendar-update.request.json trả đúng fixtures/calendar-update.response.json; giữ Meet, Google không gửi gì', async () => {
    const id = await create({ title: createRequest.body.title, addMeet: true });
    const detailBefore = (await (await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).json()) as { meet: { joinUrl: string } };

    const response = await patch(id, updateRequest.query!.scope!, updateRequest.body);

    expect(response.status).toBe(updated.status);
    expect(await response.json()).toEqual({ ...updated.body, event: { ...(updated.body.event as object), id } });
    const call = calendarFake.calls.find((c) => c.operation === 'events.patch')!;
    expect(call.query.sendUpdates).toBe('none');
    const detail = (await (await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).json()) as { meet: { joinUrl: string } };
    expect(detail.meet.joinUrl).toBe(detailBefore.meet.joinUrl);
  });

  it('DSN-2/API-05 contract: fixtures/calendar-cancel.request.json trả đúng fixtures/calendar-cancel.response.json', async () => {
    const id = await create();

    const response = await cancel(id, cancelRequest.query!.scope!);

    expect(response.status).toBe(cancelled.status);
    expect(await response.json()).toEqual(cancelled.body);
    expect(calendarFake.calls.find((c) => c.operation === 'events.delete')!.query.sendUpdates).toBe('none');
  });

  it('DSN-2/API-04 alias chưa có send-as: 409, không ghi Google', async () => {
    const id = await create({ guests: [K1] });
    gmailFake.mailbox(hubAddress).setSendAs([]);
    const before = writes().length;

    const response = await patch(id, 'all', { title: 'Khác' });

    expect(response.status).toBe(409);
    expect(writes().length).toBe(before);
  });
});
