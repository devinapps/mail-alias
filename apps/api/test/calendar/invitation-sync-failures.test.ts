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

// PLAN-9/TK-12, DSN-2/CMP-03, RZ-11: đồng bộ lời mời, đường lỗi. PostgreSQL thật, máy chủ Gmail và Calendar giả qua HTTP thật.
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const ORGANIZER = 'nguoi-to-chuc@example.com';
const K = 'khach-k@example.com';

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

interface IcsInput {
  method: 'REQUEST' | 'REPLY' | 'CANCEL';
  uid: string;
  sequence?: number;
  start?: string;
  end?: string;
  attendees: { email: string; partstat?: string }[];
}

const ics = (input: IcsInput): string =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Test//EN',
    `METHOD:${input.method}`,
    'BEGIN:VEVENT',
    `UID:${input.uid}`,
    `SEQUENCE:${input.sequence ?? 0}`,
    'DTSTAMP:20261101T000000Z',
    `DTSTART;TZID=Asia/Ho_Chi_Minh:${input.start ?? '20261112T100000'}`,
    `DTEND;TZID=Asia/Ho_Chi_Minh:${input.end ?? '20261112T110000'}`,
    'SUMMARY:Hop du an',
    `ORGANIZER;CN=Nguoi To Chuc:mailto:${ORGANIZER}`,
    ...input.attendees.map((a) => `ATTENDEE;PARTSTAT=${a.partstat ?? 'NEEDS-ACTION'}:mailto:${a.email}`),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');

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

// Dữ liệu lịch không đọc được: dòng không có ":" làm bộ đọc iCalendar từ chối.
const BROKEN_ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'METHOD:REQUEST', 'day khong phai dong lich', 'END:VCALENDAR', ''].join('\r\n');

describe('đồng bộ lời mời, đường lỗi (PLAN-9/TK-12)', () => {
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let hub: FakeMailbox;
  let hubAddress: string;
  let calendars: AliasCalendarService;
  let client: CalendarClient;
  let sync: InvitationSyncService;
  let a: { id: string; address: string };
  let sequence = 0;

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'inv-sync-fail-'));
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
    hubAddress = testAddress(`hub-syncf-${sequence}`);
    hub = gmailFake.addMailbox(hubAddress);
    const gmail = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmailFake.baseUrl, fetch: searchingFetch(() => hub, []) });
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: calendarFake.baseUrl });
    const config = { company: { timezone: COMPANY_TZ } };
    const repository = new AliasCalendarRepository(pool);
    calendars = new AliasCalendarService(repository, client, config);
    sync = new InvitationSyncService(pool, repository, config, calendars, client, gmail);
    const hubId = await seedHub(pool, { address: hubAddress });
    a = (await seedAccount(pool, { hubId, address: testAddress(`alias-af-${sequence}`) })).account;
  });

  const eventsOf = async (accountId: string): Promise<CalendarEvent[]> => {
    const { calendarId } = await calendars.ensure(accountId);
    return (await client.listEvents({ flow: GOOGLE_FLOW.hub, mailbox: hubAddress }, calendarId, { singleEvents: false })).items;
  };
  const invite = (uid: string) => hub.deliver({ raw: invitationMail({ to: [a.address], ics: ics({ method: 'REQUEST', uid, attendees: [{ email: a.address }, { email: K }] }) }) });
  const broken = () => hub.deliver({ raw: invitationMail({ to: [a.address], ics: BROKEN_ICS }) });
  const statusOf = async (messageId: string) =>
    (
      await pool.query<{ status: string; reported: boolean }>(
        'SELECT status, reported_at IS NOT NULL AS reported FROM calendar_applied_invitation WHERE account_id = $1 AND gmail_message_id = $2',
        [a.id, messageId],
      )
    ).rows[0];
  const summaryOf = (fields: Partial<Record<'created' | 'failed', number>>) => ({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0, ...fields });

  it('SPEC-8/AC-31 3 lời mời, lời mời thứ 2 hỏng; A đồng bộ: 2 sự kiện nhập; tóm tắt ghi 1 lỗi; lần đồng bộ sau không báo lại lời mời hỏng', async () => {
    invite('uid-1@example.com');
    const second = broken();
    invite('uid-3@example.com');
    expect(await sync.syncAlias(a.id)).toEqual(summaryOf({ created: 2, failed: 1 }));
    expect((await eventsOf(a.id)).map((event) => event.iCalUID).sort()).toEqual(['uid-1@example.com', 'uid-3@example.com']);
    expect(await statusOf(second.id)).toEqual({ status: 'discarded', reported: true });
    expect(await sync.syncAlias(a.id)).toEqual(summaryOf({}));
    expect(await eventsOf(a.id)).toHaveLength(2);
  });

  it('SPEC-8/AC-32 1 lời mời lỗi tạm ở lượt trước; lượt sau Google trả kết quả thành công; A đồng bộ lại: sự kiện được nhập', async () => {
    const message = invite('uid-1@example.com');
    calendarFake.failNext('events.import', { status: 503 });
    expect((await sync.syncAlias(a.id)).created).toBe(0);
    expect((await statusOf(message.id))?.status).toBe('temporary');
    expect(await eventsOf(a.id)).toEqual([]);
    expect((await sync.syncAlias(a.id)).created).toBe(1);
    expect(await eventsOf(a.id)).toHaveLength(1);
    expect((await statusOf(message.id))?.status).toBe('applied');
  });

  it('SPEC-8/AC-32 lỗi 429 và 500 cũng là lỗi tạm; lượt không dừng ở thư lỗi', async () => {
    const first = invite('uid-1@example.com');
    const second = invite('uid-2@example.com');
    calendarFake.failNext('events.import', { status: 429 }, { status: 500 });
    expect((await sync.syncAlias(a.id)).created).toBe(0);
    expect((await statusOf(first.id))?.status).toBe('temporary');
    expect((await statusOf(second.id))?.status).toBe('temporary');
    expect((await sync.syncAlias(a.id)).created).toBe(2);
  });

  it('SPEC-8/AC-33 1 lời mời đã lỗi tạm, lượt sau phát hiện không bao giờ áp được; A đồng bộ: lời mời để riêng, không báo lại ở lượt sau nữa', async () => {
    const message = invite('uid-1@example.com');
    calendarFake.failNext('events.import', { status: 503 });
    await sync.syncAlias(a.id);
    expect((await statusOf(message.id))?.status).toBe('temporary');
    calendarFake.failNext('events.import', { status: 400 });
    await sync.syncAlias(a.id);
    expect((await statusOf(message.id))?.status).toBe('discarded');
    const imports = calendarFake.callCount('events.import');
    expect(await sync.syncAlias(a.id)).toEqual(summaryOf({}));
    expect(calendarFake.callCount('events.import')).toBe(imports);
    expect(await eventsOf(a.id)).toEqual([]);
  });

  it('SPEC-8/AC-33 lời mời cũ hơn SEQUENCE đang có bị để riêng, không ghi đè bản mới', async () => {
    hub.deliver({ raw: invitationMail({ to: [a.address], ics: ics({ method: 'REQUEST', uid: 'uid-1@example.com', sequence: 2, attendees: [{ email: a.address }] }) }) });
    await sync.syncAlias(a.id);
    const old = hub.deliver({
      raw: invitationMail({ to: [a.address], ics: ics({ method: 'REQUEST', uid: 'uid-1@example.com', sequence: 1, start: '20261112T150000', end: '20261112T160000', attendees: [{ email: a.address }] }) }),
    });
    await sync.syncAlias(a.id);
    expect((await statusOf(old.id))?.status).toBe('discarded');
    expect(new Date((await eventsOf(a.id))[0]!.start!.dateTime!).toISOString()).toBe('2026-11-12T03:00:00.000Z');
  });

  it('SPEC-8/AC-34 thư có dữ liệu lịch không đọc được; A đồng bộ hai lần: lượt đầu tóm tắt ghi 1 lỗi; lượt sau không báo lại thư đó', async () => {
    const message = broken();
    expect(await sync.syncAlias(a.id)).toEqual(summaryOf({ failed: 1 }));
    expect(await statusOf(message.id)).toEqual({ status: 'discarded', reported: true });
    expect(await sync.syncAlias(a.id)).toEqual(summaryOf({}));
  });

  it('DSN-2/RZ-11 Google trả 403: thư ghi lỗi tạm và lượt dừng sớm với lỗi đó', async () => {
    const first = invite('uid-1@example.com');
    const second = invite('uid-2@example.com');
    calendarFake.failNext('events.import', { status: 403, reason: 'forbidden' });
    await expect(sync.syncAlias(a.id)).rejects.toMatchObject({ status: 403 });
    expect((await statusOf(first.id))?.status).toBe('temporary');
    expect(await statusOf(second.id)).toBeUndefined();
    expect((await sync.syncAlias(a.id)).created).toBe(2);
  });
});

