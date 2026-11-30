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
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-17, DSN-2/API-10, API-11, RZ-25: thẻ lời mời trong chi tiết thư và đích mở lịch, trên AppModule thật; token, Gmail và Calendar giả.
// Phần tìm kiếm của messages.list (q=...) do lớp fetch dưới đây trả: thư trong hộp hub có alias ở To.
const PASSWORD = 'Aa1!aaaa';
const JSON_HEADERS = { 'content-type': 'application/json' };
const fixture = <T>(name: string): T => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as T;
const tokenFetch: typeof fetch = async (input) =>
  String(input).includes(':signJwt')
    ? new Response(JSON.stringify({ signedJwt: 'jwt' }), { status: 200, headers: JSON_HEADERS })
    : new Response(JSON.stringify({ access_token: 'google-access-token', expires_in: 3600 }), { status: 200, headers: JSON_HEADERS });

const MESSAGE_ID = fixture<{ query: { messageId: string } }>('calendar-invitation-target.request.json').query.messageId;
const THREAD_ID = fixture<{ params: { id: string } }>('mail-thread-invitation.request.json').params.id;

const ics = (lines: string[]): string =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', 'METHOD:REQUEST', 'BEGIN:VEVENT', ...lines, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

// "Họp kế hoạch" 10:00 ngày 12/11 (SPEC-8/AC-66, AC-93).
const PLAN_ICS = ics([
  'UID:hop-ke-hoach@example.com',
  'SEQUENCE:0',
  'DTSTAMP:20261101T000000Z',
  'DTSTART;TZID=Asia/Ho_Chi_Minh:20261112T100000',
  'DTEND;TZID=Asia/Ho_Chi_Minh:20261112T110000',
  'SUMMARY:Họp kế hoạch',
  'ORGANIZER:mailto:nguoi-to-chuc@example.com',
]);
// SPEC-8/AC-94: dữ liệu lịch không đọc được (VEVENT thiếu DTSTART).
const BROKEN_ICS = ics(['UID:hong@example.com', 'SUMMARY:Họp kế hoạch']);

const mailRaw = (to: string, date: string, calendar: string | null): string =>
  [
    'From: nguoi-to-chuc@example.com',
    `To: ${to}`,
    'Subject: Loi moi',
    `Date: ${date}`,
    'MIME-Version: 1.0',
    ...(calendar === null
      ? ['Content-Type: text/plain; charset=UTF-8', '', 'Noi dung', '']
      : [
          'Content-Type: multipart/mixed; boundary="b1"',
          '',
          '--b1',
          'Content-Type: text/plain; charset=UTF-8',
          '',
          'Moi ban',
          '--b1',
          'Content-Type: text/calendar; method=REQUEST; name="invite.ics"',
          'Content-Disposition: attachment; filename="invite.ics"',
          'Content-Transfer-Encoding: base64',
          '',
          Buffer.from(calendar, 'utf8').toString('base64'),
          '--b1--',
          '',
        ]),
  ].join('\r\n');

describe('lời mời trong chi tiết thư và GET /api/calendar/invitation-target (PLAN-9/TK-17)', () => {
  const realFetch = globalThis.fetch;
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let harness: Harness;
  let mailbox: FakeMailbox;
  let hubId: string;
  let n = 0;
  let searchStatus = 200;

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    vi.stubGlobal('fetch', async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith(gmailFake.baseUrl) && new URL(url).searchParams.has('q') && new URL(url).pathname.endsWith('/messages')) {
        if (searchStatus !== 200) {
          return new Response(JSON.stringify({ error: { code: searchStatus, message: 'denied', errors: [{ reason: 'forbidden' }] } }), { status: searchStatus, headers: JSON_HEADERS });
        }
        const alias = /to:"([^"]+)"/.exec(new URL(url).searchParams.get('q')!)![1]!.toLowerCase();
        const messages = mailbox
          .messages()
          .filter((message) => message.raw.toLowerCase().includes(`to: ${alias}`))
          .map((message) => ({ id: message.id, threadId: message.threadId }));
        return new Response(JSON.stringify({ messages }), { status: 200, headers: JSON_HEADERS });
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
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0041_calendar.sql']) await harness.pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    vi.stubGlobal('fetch', realFetch);
    await calendarFake.stop();
    await gmailFake.stop();
  });
  beforeEach(async () => {
    await harness.pool.query('TRUNCATE alias_message_state, message_index');
    calendarFake.reset();
    gmailFake.reset();
    searchStatus = 200;
    n += 1;
    const hubAddress = testAddress(`hub-inv-${Date.now()}-${n}`);
    hubId = await seedHub(harness.pool, { address: hubAddress });
    mailbox = gmailFake.addMailbox(hubAddress);
  });

  async function login(): Promise<{ id: string; address: string; cookie: string }> {
    const { account } = await seedAccount(harness.pool, { hubId, address: testAddress(`alias-inv-${Date.now()}-${(n += 1)}`), password: PASSWORD });
    const response = await realFetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  }

  // Thư có trong hộp hub giả, chỉ mục và dòng trạng thái của alias sở hữu.
  async function mail(owner: { id: string; address: string }, calendar: string | null, date = 'Thu, 12 Nov 2026 01:00:00 +0000'): Promise<void> {
    const internalDate = 1_800_000_000_000;
    mailbox.deliver({ raw: mailRaw(owner.address, date, calendar), id: MESSAGE_ID, threadId: THREAD_ID, internalDate });
    await harness.pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hubId, MESSAGE_ID, THREAD_ID, internalDate]);
    await harness.pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, $2, true, false, 'active', to_timestamp($3 / 1000.0))`,
      [owner.id, MESSAGE_ID, internalDate],
    );
  }

  const target = (cookie: string, messageId = MESSAGE_ID): Promise<Response> =>
    realFetch(`${harness.baseUrl}/api/calendar/invitation-target?messageId=${encodeURIComponent(messageId)}`, { headers: { cookie } });
  const thread = (cookie: string): Promise<Response> => realFetch(`${harness.baseUrl}/api/mail/threads/${THREAD_ID}?view=inbox`, { headers: { cookie } });

  it('SPEC-8/AC-93 lời mời "Họp kế hoạch" ngày 12/11 chưa đồng bộ vào lịch A; A bấm link: app đồng bộ rồi trả đúng sự kiện', async () => {
    const a = await login();
    await mail(a, PLAN_ICS);
    expect(calendarFake.callCount('events.import')).toBe(0);
    const response = await target(a.cookie);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { eventId: string };
    const calendarId = (await harness.pool.query<{ calendar_id: string }>('SELECT calendar_id FROM alias_calendar WHERE account_id = $1', [a.id])).rows[0]!.calendar_id;
    const event = (await (await realFetch(`${calendarFake.baseUrl}/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(body.eventId)}`, { headers: { authorization: 'Bearer t' } })).json()) as { summary: string };
    expect(event.summary).toBe('Họp kế hoạch');
  });

  it('SPEC-8/AC-94 lời mời ngày 12/11 có dữ liệu lịch không đọc được; A bấm link: mở ngày 12/11 kèm notOnCalendar', async () => {
    const a = await login();
    // Header Date 20:00 UTC ngày 11/11 là 03:00 ngày 12/11 theo giờ công ty.
    await mail(a, BROKEN_ICS, 'Wed, 11 Nov 2026 20:00:00 +0000');
    const response = await target(a.cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(fixture<{ body: unknown }>('calendar-invitation-target.missing.response.json').body);
  });

  it('DSN-2/API-10 phản hồi khớp fixtures/calendar-invitation-target.response.json; lượt đồng bộ đang chạy thì chờ nó xong', async () => {
    const a = await login();
    await mail(a, PLAN_ICS);
    const expected = fixture<{ status: number; body: Record<string, unknown> }>('calendar-invitation-target.response.json');
    const holder = await harness.pool.connect();
    await holder.query("SELECT pg_advisory_lock(hashtext('calsync:' || $1))", [a.id]);
    let settled = false;
    const pending = target(a.cookie).then((response) => ((settled = true), response));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(settled).toBe(false);
    await holder.query("SELECT pg_advisory_unlock(hashtext('calsync:' || $1))", [a.id]);
    holder.release();
    const response = await pending;
    expect(response.status).toBe(expected.status);
    const body = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(Object.keys(expected.body).sort());
    for (const key of Object.keys(expected.body)) expect(typeof body[key], key).toBe(typeof expected.body[key]);
  });

  it('DSN-2/API-10 thư không thuộc alias: 404, không gọi Google', async () => {
    const a = await login();
    const b = await login();
    await mail(b, PLAN_ICS);
    const before = gmailFake.callCount();
    expect((await target(a.cookie)).status).toBe(404);
    expect((await target(a.cookie, 'khong-co')).status).toBe(404);
    expect(gmailFake.callCount()).toBe(before);
  });

  it('DSN-2/API-11 chi tiết thư lời mời gửi tới alias có invitation khớp fixtures/mail-thread-invitation.response.json', async () => {
    const a = await login();
    await mail(a, PLAN_ICS);
    const expected = fixture<{ status: number; body: { invitation: unknown } }>('mail-thread-invitation.response.json');
    const response = await thread(a.cookie);
    expect(response.status).toBe(expected.status);
    expect(((await response.json()) as { invitation: unknown }).invitation).toEqual(expected.body.invitation);
  });

  it('DSN-2/API-11 chi tiết thư không có dữ liệu lịch: không có trường invitation', async () => {
    const a = await login();
    await mail(a, null);
    const response = await thread(a.cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty('invitation');
  });

  it('DSN-2/RZ-11 Google từ chối quyền khi đồng bộ (401, 403): 502 CALENDAR_SYNC_DENIED như DSN-2/API-09', async () => {
    const a = await login();
    await mail(a, PLAN_ICS);
    for (const status of [401, 403]) {
      searchStatus = status;
      const response = await target(a.cookie);
      expect(response.status).toBe(502);
      const body = (await response.json()) as { code: string; details?: { message: string } };
      expect(body.code).toBe('CALENDAR_SYNC_DENIED');
      expect(body.details?.message).toBe('Chưa đồng bộ được lời mời. Hãy bấm Làm mới.');
    }
  });

  it('DSN-2/API-11 thư thu gọn mở sau (/messages/:id/body) cũng có invitation khớp fixture', async () => {
    const a = await login();
    await mail(a, PLAN_ICS);
    const expected = fixture<{ body: { invitation: unknown } }>('mail-thread-invitation.response.json');
    const response = await realFetch(`${harness.baseUrl}/api/mail/messages/${MESSAGE_ID}/body`, { headers: { cookie: a.cookie } });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { invitation: unknown }).invitation).toEqual(expected.body.invitation);
  });

  // PLAN-6/TK-27: tệp Drive của sự kiện trong khu Đính kèm của thư lời mời (SPEC-5/R-20, DSN-2/API-11).
  const ATTACH_ICS = PLAN_ICS.replace('SEQUENCE:0', 'SEQUENCE:0\r\nATTACH;FILENAME=Agenda.pdf;FMTTYPE=application/pdf:https://drive.google.com/file/d/1\r\nATTACH;FILENAME=Hoa don.pdf:https://evil.example/login');
  const invitationOf = async (cookie: string) => ((await (await thread(cookie)).json()) as { invitation: { attachments: unknown[] } }).invitation;

  it('SPEC-5/AC-100 thư lời mời có invite.ics; sự kiện đã đồng bộ có "Agenda.pdf": invitation.attachments có tệp Drive, link lạ bị bỏ', async () => {
    const a = await login();
    await mail(a, ATTACH_ICS);
    expect((await target(a.cookie)).status).toBe(200);
    expect((await invitationOf(a.cookie)).attachments).toEqual([{ title: 'Agenda.pdf', mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1' }]);
  });

  it('SPEC-5/AC-101 sự kiện chưa có trên lịch alias: chip lấy từ ATTACH của thư ("Agenda.pdf"), link lạ bị bỏ, mở thư không chạy đồng bộ', async () => {
    const a = await login();
    await mail(a, ATTACH_ICS);
    expect((await invitationOf(a.cookie)).attachments).toEqual([{ title: 'Agenda.pdf', mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1' }]);
    expect(calendarFake.calls.filter((call) => call.operation === 'events.import')).toHaveLength(0);
  });

  it('SPEC-5/AC-103 sự kiện đã bị hủy: invitation.attachments rỗng', async () => {
    const a = await login();
    await mail(a, ATTACH_ICS);
    await target(a.cookie);
    const { rows } = await harness.pool.query<{ calendar_id: string }>('SELECT calendar_id FROM alias_calendar WHERE account_id = $1', [a.id]);
    for (const event of calendarFake.calendar(rows[0]!.calendar_id)!.events.values()) event.resource.status = 'cancelled';
    expect((await invitationOf(a.cookie)).attachments).toEqual([]);
  });

  it('SPEC-5/AC-110 thư cập nhật có hai ATTACH: chip theo tệp lịch của chính thư, trùng tên và link chỉ một lần; thư mở sau qua /body cũng vậy', async () => {
    const a = await login();
    await mail(a, ATTACH_ICS.replace('SEQUENCE:0', 'SEQUENCE:0\r\nATTACH;FILENAME=Ke hoach:https://docs.google.com/document/d/2\r\nATTACH;FILENAME=Agenda.pdf;FMTTYPE=application/pdf:https://drive.google.com/file/d/1'));
    expect((await invitationOf(a.cookie)).attachments.map((file) => (file as { title: string }).title)).toEqual(['Ke hoach', 'Agenda.pdf']);
    const body = (await (await realFetch(`${harness.baseUrl}/api/mail/messages/${MESSAGE_ID}/body`, { headers: { cookie: a.cookie } })).json()) as { invitation: { attachments: { title: string }[] } };
    expect(body.invitation.attachments.map((file) => file.title)).toEqual(['Ke hoach', 'Agenda.pdf']);
  });

  it('SPEC-5/AC-111 alias đã trả lời No vẫn thấy tệp; tệp không có tên hiện link làm tên', async () => {
    const a = await login();
    await mail(a, PLAN_ICS.replace('SEQUENCE:0', 'SEQUENCE:0\r\nATTACH:https://drive.google.com/file/d/7'));
    await target(a.cookie);
    const { rows } = await harness.pool.query<{ calendar_id: string }>('SELECT calendar_id FROM alias_calendar WHERE account_id = $1', [a.id]);
    for (const event of calendarFake.calendar(rows[0]!.calendar_id)!.events.values()) {
      event.resource.attendees = [{ email: rows[0]!.calendar_id, responseStatus: 'declined' }];
    }
    expect((await invitationOf(a.cookie)).attachments).toEqual([{ title: 'https://drive.google.com/file/d/7', mimeType: null, url: 'https://drive.google.com/file/d/7' }]);
  });

  it('SPEC-5/AC-114 sự kiện có "Agenda.pdf" link Drive và "Hoa don.pdf" link https://evil.example/login: chỉ còn "Agenda.pdf"', async () => {
    const a = await login();
    await mail(a, ATTACH_ICS);
    await target(a.cookie);
    expect((await invitationOf(a.cookie)).attachments.map((file) => (file as { title: string }).title)).toEqual(['Agenda.pdf']);
  });

  // PLAN-9/TK-37: thẻ lời mời đầu thư (SPEC-8/R-25 1.0.0, DSN-2/API-11).
  const cardIcs = (alias: string, lines: string[] = [], method = 'REQUEST', organizer = 'nguoi-to-chuc@example.com') =>
    ics([
      'UID:the-loi-moi@example.com',
      'SEQUENCE:0',
      'DTSTAMP:20261101T000000Z',
      'DTSTART;TZID=Asia/Ho_Chi_Minh:20261119T143000',
      'DTEND;TZID=Asia/Ho_Chi_Minh:20261119T153000',
      'SUMMARY:Test attach file',
      'LOCATION:Ho Chi Minh City\\, Vietnam\\; https://meet.google.com/iik-cozj-jmf',
      `ORGANIZER;CN=Hoa:mailto:${organizer}`,
      `ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:${alias}`,
      ...lines,
    ]).replace('METHOD:REQUEST', `METHOD:${method}`);
  type Card = { start: string; end: string | null; allDay: boolean; location: string | null; organizer: string | null; organizerIsAlias: boolean; cancelled: boolean; event: { id: string; isGuest: boolean; isOrganizer: boolean; myResponse: string | null; meet: { joinUrl: string } | null } | null };
  const cardOf = async (cookie: string) => (await invitationOf(cookie)) as unknown as Card;

  it('SPEC-8/AC-104 sự kiện đã có trên lịch, A là khách: invitation có giờ kết thúc, địa điểm, người tổ chức và event với Meet', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address));
    await target(a.cookie);
    const card = await cardOf(a.cookie);
    expect(card).toMatchObject({ start: '2026-11-19T14:30:00+07:00', end: '2026-11-19T15:30:00+07:00', allDay: false, organizer: 'nguoi-to-chuc@example.com', organizerIsAlias: false, cancelled: false });
    expect(card.location).toContain('https://meet.google.com/iik-cozj-jmf');
    expect(card.event).toMatchObject({ isGuest: true, isOrganizer: false, myResponse: 'needsAction', meet: { joinUrl: 'https://meet.google.com/iik-cozj-jmf' } });
  });

  it('SPEC-8/N-04 sự kiện đã có trên lịch: mở thư chỉ gọi Calendar một lần events.list, không events.get, không calendars.get; .ics tải tối đa một lần', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address));
    await target(a.cookie);
    const ops = ['events.list', 'events.get', 'calendars.get'] as const;
    const before = Object.fromEntries(ops.map((op) => [op, calendarFake.callCount(op)]));
    const attachmentsBefore = gmailFake.callCount('messages.attachments.get');
    const card = await cardOf(a.cookie);
    expect(card.event).toMatchObject({ isGuest: true, isOrganizer: false, myResponse: 'needsAction', meet: { joinUrl: 'https://meet.google.com/iik-cozj-jmf' } });
    expect(Object.fromEntries(ops.map((op) => [op, calendarFake.callCount(op) - before[op]!]))).toEqual({ 'events.list': 1, 'events.get': 0, 'calendars.get': 0 });
    expect(gmailFake.callCount('messages.attachments.get') - attachmentsBefore).toBeLessThanOrEqual(1);
  });

  it('SPEC-8/AC-111 người tổ chức trong lời mời là A, chưa đồng bộ: organizerIsAlias true, event null', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address, [], 'REQUEST', a.address));
    const card = await cardOf(a.cookie);
    expect(card).toMatchObject({ organizerIsAlias: true, event: null, cancelled: false });
  });

  it('SPEC-8/AC-112 sự kiện đã bị người tổ chức hủy trên lịch: cancelled true, event null', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address));
    await target(a.cookie);
    const { rows } = await harness.pool.query<{ calendar_id: string }>('SELECT calendar_id FROM alias_calendar WHERE account_id = $1', [a.id]);
    for (const event of calendarFake.calendar(rows[0]!.calendar_id)!.events.values()) event.resource.status = 'cancelled';
    expect(await cardOf(a.cookie)).toMatchObject({ cancelled: true, event: null });
  });

  it('SPEC-8/AC-119 thư hủy METHOD:CANCEL: cancelled true', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address, [], 'CANCEL'));
    expect(await cardOf(a.cookie)).toMatchObject({ cancelled: true });
  });

  it('SPEC-8/AC-120 Google Calendar lỗi khi đọc sự kiện: thư vẫn mở, event null, không tệp', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address));
    await target(a.cookie);
    calendarFake.failNext('events.list', { status: 503 });
    const response = await thread(a.cookie);
    expect(response.status).toBe(200);
    const card = ((await response.json()) as { invitation: Card & { attachments: unknown[] } }).invitation;
    expect(card).toMatchObject({ title: 'Test attach file', event: null, attachments: [] });
  });

  it('SPEC-5/AC-115 tệp host giả, http và docs.google.com: chỉ còn tệp docs.google.com', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address, [
      'ATTACH;FILENAME=A.pdf:https://drive.google.com.evil.example/file/d/5',
      'ATTACH;FILENAME=B.pdf:http://drive.google.com/file/d/4',
      'ATTACH;FILENAME=C.pdf:https://docs.google.com/document/d/2',
    ]));
    await target(a.cookie);
    expect((await invitationOf(a.cookie)).attachments.map((file) => (file as { title: string }).title)).toEqual(['C.pdf']);
  });

  it('SPEC-5/AC-116 thư hủy METHOD:CANCEL có ATTACH "Agenda.pdf": không có chip', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address, ['ATTACH;FILENAME=Agenda.pdf:https://drive.google.com/file/d/1'], 'CANCEL'));
    expect(await cardOf(a.cookie)).toMatchObject({ cancelled: true, attachments: [] });
  });

  it('SPEC-5/AC-117 Google Calendar lỗi khi đọc sự kiện: vẫn có chip "Agenda.pdf" từ thư', async () => {
    const a = await login();
    await mail(a, cardIcs(a.address, ['ATTACH;FILENAME=Agenda.pdf:https://drive.google.com/file/d/1']));
    await target(a.cookie);
    calendarFake.failNext('events.list', { status: 503 });
    const card = await cardOf(a.cookie);
    expect(card).toMatchObject({ event: null, attachments: [{ title: 'Agenda.pdf', mimeType: null, url: 'https://drive.google.com/file/d/1' }] });
  });
});
