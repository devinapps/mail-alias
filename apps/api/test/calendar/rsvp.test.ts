import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { CalendarController } from '../../src/calendar/calendar.controller';
import { CalendarReadService } from '../../src/calendar/calendar-read.service';
import { CalendarWriteService } from '../../src/calendar/calendar-write.service';
import { CalendarMailer } from '../../src/calendar/mailer/calendar-mailer';
import type { RsvpService } from '../../src/calendar/rsvp.service';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { CalendarClient, type CalendarEvent } from '../../src/google/calendar.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-14, DSN-2/API-06, RZ-12: RSVP qua HTTP thật, PostgreSQL thật, Calendar và Gmail giả.
const PASSWORD = 'Aa1!aaaa';
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const PARTIAL = 'Đã lưu, nhưng gửi lời mời lỗi';
type Fixture = { status: number; body: Record<string, unknown>; params?: Record<string, string> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const rsvpRequest = fixture('calendar-rsvp.request.json');
const rsvpResponse = fixture('calendar-rsvp.response.json');
const forbidden = fixture('calendar-rsvp.forbidden.response.json');
const notRecorded = fixture('calendar-rsvp.not-recorded.response.json');

const header = (raw: string, name: string): string => new RegExp(`^${name}: (.*)$`, 'm').exec(raw)?.[1] ?? '';
const subject = (raw: string): string =>
  (/^Subject: (.*(?:\r\n[ \t].*)*)/m.exec(raw)?.[1] ?? '').replace(/\r\n[ \t]/g, ' ').replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/gi, (_, b64: string) => Buffer.from(b64, 'base64').toString('utf8'));
// Phần text/calendar của thư, giải base64, bỏ gập dòng.
const calendarPart = (raw: string): string => {
  const match = /Content-Type: text\/calendar[^\r\n]*\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(raw);
  return Buffer.from((match?.[1] ?? '').replace(/\r\n/g, ''), 'base64').toString('utf8').replace(/\r\n[ \t]/g, '');
};

// Lỗi đi qua bộ lọc chung (DSN-1/RZ-93): `code` của fixture, câu của fixture ở details.message.
async function expectError(response: Response, expected: Fixture): Promise<void> {
  expect(response.status).toBe(expected.status);
  const body = (await response.json()) as { code: string; details?: { message?: string } };
  expect(body.code).toBe(expected.body.code);
  if (expected.body.message !== undefined) expect(body.details?.message).toBe(expected.body.message);
}

interface Alias {
  id: string;
  address: string;
  cookie: string;
}

describe('trả lời lời mời: POST /api/calendar/events/:id/rsvp (PLAN-9/TK-14)', () => {
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let read: CalendarReadService;
  let write: CalendarWriteService;
  let rsvp: RsvpService;
  let client: CalendarClient;
  let calendars: AliasCalendarService;
  let hubAddress: string;
  let a: Alias;
  let b: Alias;
  let sequence = 0;
  const ORGANIZER = 'sep@ngoai.example';
  const OTHER = 'khach@ngoai.example';

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0041_calendar.sql'), 'utf8'));
    read = harness.app.get(CalendarReadService);
    write = harness.app.get(CalendarWriteService);
    rsvp = harness.app.get(CalendarController).rsvps;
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
    const mailer = new CalendarMailer(new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmailFake.baseUrl }));
    Object.assign(read as object, { client, calendars, config });
    Object.assign(write as object, { client, calendars, mailer, config });
    Object.assign(rsvp as object, { client, mailer, config });
    hubAddress = testAddress(`hub-rsvp${(sequence += 1)}-${Date.now()}`);
    const hubId = await seedHub(pool, { address: hubAddress });
    a = await alias(hubId, 'alias-a');
    b = await alias(hubId, 'alias-b');
    gmailFake.addMailbox(hubAddress).setSendAs([
      { sendAsEmail: a.address, verificationStatus: 'accepted' },
      { sendAsEmail: b.address, verificationStatus: 'accepted' },
    ]);
  });

  async function alias(hubId: string, label: string): Promise<Alias> {
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`${label}-${sequence}-${Date.now()}`), password: PASSWORD });
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    return { id: account.id, address: account.address, cookie: (login.headers.get('set-cookie') ?? '').split(';')[0]! };
  }
  const ref = () => ({ flow: GOOGLE_FLOW.hub, mailbox: hubAddress });
  const resourceOf = (calendarId: string, id: string) => (calendarFake.calendar(calendarId)!.events.get(id) as unknown as { resource: Record<string, unknown> }).resource;

  // Lời mời đã nhận trên lịch của `guest` (như đường nhận lời mời của DSN-2/RZ-08): organizer của lời mời, attendee mang calendar_id, khách ghi ở event_guest.
  async function seedInvitation(guest: Alias, organizer: string, options: { guests?: string[]; id?: string } = {}) {
    const { calendarId } = await calendars.ensure(guest.id);
    const created = await client.insertEvent(
      ref(),
      calendarId,
      { ...(options.id ? { id: options.id } : {}), summary: 'Họp đối tác', start: { dateTime: '2026-11-12T10:00:00+07:00' }, end: { dateTime: '2026-11-12T11:00:00+07:00' } },
      { timeZone: COMPANY_TZ },
    );
    const resource = resourceOf(calendarId, created.id);
    resource.organizer = { email: organizer };
    resource.attendees = [
      { email: organizer, responseStatus: 'accepted', organizer: true },
      { email: OTHER, responseStatus: 'tentative' },
      { email: calendarId, responseStatus: 'needsAction' },
    ];
    const guests = options.guests ?? [guest.address, OTHER];
    await pool.query('INSERT INTO event_guest (account_id, ical_uid, address) SELECT $1, $2, lower(unnest($3::text[]))', [guest.id, String(resource.iCalUID), guests]);
    return { calendarId, id: created.id };
  }
  const attendee = (calendarId: string, id: string, email: string) =>
    (resourceOf(calendarId, id).attendees as { email: string; responseStatus: string }[]).find((row) => row.email === email)?.responseStatus;
  const post = (who: Alias, id: string, response: string) =>
    fetch(`${harness.baseUrl}/api/calendar/events/${id}/rsvp`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: who.cookie }, body: JSON.stringify({ response }) });
  const sent = () => gmailFake.mailbox(hubAddress).sent;
  const pending = async (who: Alias, eventId: string) =>
    (await pool.query<{ kind: string; recipients: string[] }>('SELECT kind, recipients FROM calendar_pending_email WHERE account_id = $1 AND event_id = $2', [who.id, eventId])).rows;

  it('SPEC-8/AC-35 A là khách của sự kiện do người ngoài tổ chức; A chọn Yes: câu trả lời đọc lại là accepted; người tổ chức nhận "Accepted:" từ A chỉ nêu A; câu trả lời của khách khác giữ nguyên', async () => {
    const { calendarId, id } = await seedInvitation(a, ORGANIZER);

    const response = await post(a, id, 'accepted');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ myResponse: 'accepted', outcome: 'sent' });
    expect(attendee(calendarId, id, calendarId)).toBe('accepted');
    expect(attendee(calendarId, id, OTHER)).toBe('tentative');
    expect(attendee(calendarId, id, ORGANIZER)).toBe('accepted');
    expect(((await (await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).json()) as { myResponse: string }).myResponse).toBe('accepted');
    expect(sent()).toHaveLength(1);
    const mail = sent()[0]!.raw;
    expect(header(mail, 'To')).toBe(ORGANIZER);
    expect(header(mail, 'From')).toContain(a.address);
    expect(subject(mail)).toMatch(/^Accepted:/);
    const ics = calendarPart(mail);
    expect(ics).toContain('METHOD:REPLY');
    const attendees = ics.split('\r\n').filter((line) => line.startsWith('ATTENDEE'));
    expect(attendees).toHaveLength(1);
    expect(attendees[0]).toContain(`mailto:${a.address}`);
    expect(attendees[0]).toContain('PARTSTAT=ACCEPTED');
    expect(ics).not.toContain(OTHER);
    expect(ics).not.toContain(calendarId);
    expect(ics).not.toContain(hubAddress);
  });

  it('DSN-2/API-06 contract: request fixtures/calendar-rsvp.request.json trả fixtures/calendar-rsvp.response.json', async () => {
    const { id } = await seedInvitation(a, ORGANIZER, { id: rsvpRequest.params!.id });

    const response = await post(a, id, rsvpRequest.body.response as string);

    expect(id).toBe(rsvpRequest.params!.id);
    expect(response.status).toBe(rsvpResponse.status);
    expect(await response.json()).toEqual(rsvpResponse.body);
  });

  it('SPEC-8/R-12 cùng hub: B là khách sự kiện A tổ chức, B chọn Yes 5 lần liên tiếp, mỗi lần đọc lại là accepted (bản giả; Google thật ở SPEC-8/AC-36, TK-22)', async () => {
    const { calendarId, id } = await seedInvitation(b, a.address, { guests: [b.address] });
    for (let run = 0; run < 5; run += 1) {
      resourceOf(calendarId, id).attendees = [{ email: calendarId, responseStatus: 'needsAction' }, { email: a.address, organizer: true, responseStatus: 'accepted' }];
      const response = await post(b, id, 'accepted');
      expect(await response.json()).toEqual({ myResponse: 'accepted', outcome: 'sent' });
      expect(attendee(calendarId, id, calendarId)).toBe('accepted');
    }
    expect(sent().filter((mail) => header(mail.raw, 'To') === a.address)).toHaveLength(5);
  });

  it('SPEC-8/AC-37 A là người tổ chức; A mở sự kiện của mình: không có nút Yes/Maybe/No; không thư trả lời nào được gửi', async () => {
    const { calendarId, id } = await seedInvitation(a, a.address);
    resourceOf(calendarId, id).extendedProperties = { private: { organizer: a.address } };

    const detail = (await (await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).json()) as { isGuest: boolean; myResponse: unknown };
    expect(detail.isGuest).toBe(false);
    expect(detail.myResponse).toBeNull();

    await expectError(await post(a, id, 'accepted'), forbidden);
    expect(sent()).toHaveLength(0);
    expect(calendarFake.callCount('events.patch')).toBe(0);
  });

  it('SPEC-8/AC-38 A không phải khách sự kiện; A gửi RSVP thẳng tới backend: bị từ chối, không thư nào được gửi', async () => {
    const { id } = await seedInvitation(a, ORGANIZER, { guests: [OTHER] });

    await expectError(await post(a, id, 'accepted'), forbidden);
    expect(sent()).toHaveLength(0);
    expect(calendarFake.callCount('events.patch')).toBe(0);
  });

  it('SPEC-8/AC-39 Google ghi câu trả lời không thành; A chọn No: người dùng thấy lỗi thay vì thành công', async () => {
    const { calendarId, id } = await seedInvitation(a, ORGANIZER);
    // Google trả thành công mà không đổi câu trả lời (DSN-2/RSK-02).
    Object.assign(rsvp as object, {
      client: Object.assign(Object.create(client) as CalendarClient, { patchEvent: async (): Promise<CalendarEvent> => client.getEvent(ref(), calendarId, id) }),
    });

    await expectError(await post(a, id, 'declined'), notRecorded);
    expect(attendee(calendarId, id, calendarId)).toBe('needsAction');
    expect(sent()).toHaveLength(0);
  });

  it('SPEC-8/R-06 alias chưa có send-as: 409, không ghi Google', async () => {
    const { id } = await seedInvitation(a, ORGANIZER);
    gmailFake.mailbox(hubAddress).setSendAs([]);

    const response = await post(a, id, 'accepted');

    expect(response.status).toBe(409);
    expect(calendarFake.callCount('events.patch')).toBe(0);
  });

  it('SPEC-8/R-22 sự kiện đã hủy: 404, không ghi', async () => {
    const { calendarId, id } = await seedInvitation(a, ORGANIZER);
    resourceOf(calendarId, id).status = 'cancelled';

    expect((await post(a, id, 'accepted')).status).toBe(404);
    expect(calendarFake.callCount('events.patch')).toBe(0);
  });

  it('DSN-2/API-06 câu trả lời ngoài accepted|tentative|declined: 400', async () => {
    const { id } = await seedInvitation(a, ORGANIZER);

    expect((await post(a, id, 'needsAction')).status).toBe(400);
  });

  it('SPEC-8/R-18 thư REPLY lỗi: kết quả một phần, dòng chờ kind reply gửi người tổ chức; Gửi lại dựng REPLY từ câu trả lời đã lưu', async () => {
    const { id } = await seedInvitation(a, ORGANIZER);
    gmailFake.failNext('messages.send', { status: 400 });

    const response = await post(a, id, 'tentative');

    expect(await response.json()).toEqual({ myResponse: 'tentative', outcome: 'partial', message: PARTIAL });
    expect(await pending(a, id)).toEqual([{ kind: 'reply', recipients: [ORGANIZER] }]);

    const again = await fetch(`${harness.baseUrl}/api/calendar/events/${id}/resend`, { method: 'POST', headers: { cookie: a.cookie } });

    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ outcome: 'sent' });
    expect(sent()).toHaveLength(1);
    expect(header(sent()[0]!.raw, 'To')).toBe(ORGANIZER);
    expect(subject(sent()[0]!.raw)).toMatch(/^Tentative:/);
    expect(calendarPart(sent()[0]!.raw)).toContain('PARTSTAT=TENTATIVE');
    expect(await pending(a, id)).toEqual([]);
  });
});
