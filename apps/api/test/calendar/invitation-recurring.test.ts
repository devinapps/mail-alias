import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { InvitationSyncService } from '../../src/calendar/sync/invitation-sync.service';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { CalendarClient, type CalendarEvent } from '../../src/google/calendar.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-13, DSN-2/RZ-13, DM-10: lời mời lặp; đổi hay hủy một lần lặp áp vào đúng lần đó (SRC-1#L417). PostgreSQL thật, máy chủ Gmail và Calendar giả qua HTTP thật.
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const ORGANIZER = 'nguoi-to-chuc@example.com';

// FakeGmail chỉ hiểu q = rfc822msgid:...; lớp này thay Gmail ở phần tìm kiếm của messages.list, theo đúng nghĩa của truy vấn RZ-09:
// `in:inbox`/`in:spam` lọc theo label, `to:`/`cc:` khớp lỏng như Gmail (chuỗi con trong To, Cc, cả Delivered-To) để bước lọc header
// chính xác của app được thử thật. Mọi lời gọi khác đi thẳng tới máy chủ giả.
function searchingFetch(mailbox: () => FakeMailbox, queries: string[]): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const q = url.searchParams.get('q');
    if (q === null || !url.pathname.endsWith('/messages')) return fetch(input, init);
    queries.push(q);
    const labels = [...q.matchAll(/in:(\w+)/g)].map((m) => m[1]!.toUpperCase());
    const alias = /to:"([^"]+)"/.exec(q)![1]!.toLowerCase();
    const messages = mailbox()
      .messages()
      .filter((message) => message.labelIds.some((label) => labels.includes(label)))
      .filter((message) => {
        const head = message.raw.slice(0, message.raw.indexOf('\r\n\r\n')).toLowerCase();
        return head.split('\r\n').some((line) => /^(to|cc|delivered-to):/.test(line) && line.includes(alias));
      })
      .map((message) => ({ id: message.id, threadId: message.threadId }));
    return new Response(JSON.stringify({ messages }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
}

interface MailInput {
  from?: string;
  to: string[];
  cc?: string[];
  deliveredTo?: string[];
  ics: string;
}

const invitationMail = (input: MailInput): string =>
  [
    `From: ${input.from ?? ORGANIZER}`,
    `To: ${input.to.join(', ')}`,
    ...(input.cc ? [`Cc: ${input.cc.join(', ')}`] : []),
    ...(input.deliveredTo ?? []).map((address) => `Delivered-To: ${address}`),
    'Subject: Loi moi',
    'MIME-Version: 1.0',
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
    Buffer.from(input.ics, 'utf8').toString('base64'),
    '--b1--',
    '',
  ].join('\r\n');

interface VeventInput {
  start: string;
  end: string;
  sequence?: number;
  rrule?: string;
  recurrenceId?: string;
}

const UID = 'chuoi-tuan@google.com';

const ics = (method: 'REQUEST' | 'CANCEL', attendee: string, vevents: VeventInput[]): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
    `METHOD:${method}`,
    ...vevents.flatMap((v) => [
      'BEGIN:VEVENT',
      `UID:${UID}`,
      `SEQUENCE:${v.sequence ?? 0}`,
      'DTSTAMP:20261101T000000Z',
      `DTSTART;TZID=Asia/Ho_Chi_Minh:${v.start}`,
      `DTEND;TZID=Asia/Ho_Chi_Minh:${v.end}`,
      ...(v.rrule ? [`RRULE:${v.rrule}`] : []),
      ...(v.recurrenceId ? [`RECURRENCE-ID;TZID=Asia/Ho_Chi_Minh:${v.recurrenceId}`] : []),
      ...(method === 'CANCEL' ? ['STATUS:CANCELLED'] : []),
      'SUMMARY:Hop tuan',
      `ORGANIZER;CN=Nguoi To Chuc:mailto:${ORGANIZER}`,
      `ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:${attendee}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');

describe('lời mời lặp (PLAN-9/TK-13)', () => {
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let hub: FakeMailbox;
  let hubAddress: string;
  let client: CalendarClient;
  let calendars: AliasCalendarService;
  let sync: InvitationSyncService;
  let a: { id: string; address: string };
  let sequence = 0;

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'inv-recur-'));
    for (const file of ['0001_hub_account.sql', '0041_calendar.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
    await calendarFake.stop();
    await gmailFake.stop();
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE calendar_applied_invitation, event_guest, alias_calendar, account, hub CASCADE');
    calendarFake.reset();
    gmailFake.reset();
    sequence += 1;
    hubAddress = testAddress(`hub-recur-${sequence}`);
    hub = gmailFake.addMailbox(hubAddress);
    const gmail = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmailFake.baseUrl, fetch: searchingFetch(() => hub, []) });
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: calendarFake.baseUrl });
    const config = { company: { timezone: COMPANY_TZ } };
    const repository = new AliasCalendarRepository(pool);
    calendars = new AliasCalendarService(repository, client, config);
    sync = new InvitationSyncService(pool, repository, config, calendars, client, gmail);
    const hubId = await seedHub(pool, { address: hubAddress });
    a = (await seedAccount(pool, { hubId, address: testAddress(`alias-a-${sequence}`) })).account;
  });

  // Mọi lần diễn ra trên lịch A, dạng thời điểm UTC.
  const occurrences = async (): Promise<string[]> => {
    const { calendarId } = await calendars.ensure(a.id);
    const items = (await client.listEvents({ flow: GOOGLE_FLOW.hub, mailbox: hubAddress }, calendarId, { singleEvents: true })).items;
    return items.map((event: CalendarEvent) => new Date(event.start!.dateTime!).toISOString());
  };
  const deliver = (text: string) => hub.deliver({ raw: invitationMail({ to: [a.address], ics: text }) });
  // Hằng tuần, thứ Năm 10:00 giờ Hà Nội, 6 tuần từ 5/11/2026.
  const series = () => deliver(ics('REQUEST', a.address, [{ start: '20261105T100000', end: '20261105T110000', rrule: 'FREQ=WEEKLY;COUNT=6' }]));
  const SIX_WEEKS = ['2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03', '2026-12-10'].map((day) => `${day}T03:00:00.000Z`);

  it('SPEC-8/AC-40 lời mời lặp hằng tuần từ Google trong 6 tuần; A đồng bộ: sự kiện hiện ở cả 6 tuần', async () => {
    series();
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 1, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
    expect(await occurrences()).toEqual(SIX_WEEKS);
  });

  it('SPEC-8/AC-41 chuỗi đã nhập; người tổ chức dời lần thứ 3; A đồng bộ: chỉ lần thứ 3 dời; các lần khác giữ nguyên', async () => {
    series();
    await sync.syncAlias(a.id);
    deliver(ics('REQUEST', a.address, [{ start: '20261119T150000', end: '20261119T160000', sequence: 1, recurrenceId: '20261119T100000' }]));
    await sync.syncAlias(a.id);
    const expected = [...SIX_WEEKS];
    expected[2] = '2026-11-19T08:00:00.000Z';
    expect(await occurrences()).toEqual(expected);
    expect(calendarFake.callCount('events.import')).toBe(1);
  });

  it('SPEC-8/AC-42 chuỗi đã nhập; người tổ chức hủy lần thứ 2; A đồng bộ: chỉ ngày đó biến mất', async () => {
    series();
    await sync.syncAlias(a.id);
    deliver(ics('CANCEL', a.address, [{ start: '20261112T100000', end: '20261112T110000', sequence: 1, recurrenceId: '20261112T100000' }]));
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 0, updatedAnswers: 0, cancelled: 1, failed: 0, fromSpam: 0 });
    expect(await occurrences()).toEqual(SIX_WEEKS.filter((_, index) => index !== 1));
  });

  it('SPEC-8/AC-41 lần thứ 3 dời tới trước chuỗi; A đồng bộ: chưa áp, ghi lỗi tạm; chuỗi tới, A đồng bộ: chuỗi nhập và lần thứ 3 ở giờ mới', async () => {
    const moved = deliver(ics('REQUEST', a.address, [{ start: '20261119T150000', end: '20261119T160000', sequence: 1, recurrenceId: '20261119T100000' }]));
    const first = await sync.syncAlias(a.id);
    expect(first).toEqual({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
    expect(await occurrences()).toEqual([]);
    const status = await pool.query<{ status: string }>('SELECT status FROM calendar_applied_invitation WHERE account_id = $1 AND gmail_message_id = $2', [a.id, moved.id]);
    expect(status.rows).toEqual([{ status: 'temporary' }]);
    series();
    const second = await sync.syncAlias(a.id);
    expect(second).toEqual({ created: 1, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
    const expected = [...SIX_WEEKS];
    expected[2] = '2026-11-19T08:00:00.000Z';
    expect(await occurrences()).toEqual(expected);
  });
  it('SPEC-8/R-11 chuỗi đã nhập rồi bị hủy; thư dời lần thứ 3 tới; A đồng bộ: thư bị bỏ (discarded) sau một lượt, không nhập gì, failed báo một lần', async () => {
    series();
    await sync.syncAlias(a.id);
    deliver(ics('CANCEL', a.address, [{ start: '20261105T100000', end: '20261105T110000', sequence: 1, rrule: 'FREQ=WEEKLY;COUNT=6' }]));
    await sync.syncAlias(a.id);
    expect(await occurrences()).toEqual([]);
    const moved = deliver(ics('REQUEST', a.address, [{ start: '20261119T150000', end: '20261119T160000', sequence: 1, recurrenceId: '20261119T100000' }]));
    const first = await sync.syncAlias(a.id);
    expect(first).toEqual({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 1, fromSpam: 0 });
    const status = await pool.query<{ status: string }>('SELECT status FROM calendar_applied_invitation WHERE account_id = $1 AND gmail_message_id = $2', [a.id, moved.id]);
    expect(status.rows).toEqual([{ status: 'discarded' }]);
    expect(await occurrences()).toEqual([]);
    expect(calendarFake.callCount('events.import')).toBe(1);
    const second = await sync.syncAlias(a.id);
    expect(second).toEqual({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
  });
});
