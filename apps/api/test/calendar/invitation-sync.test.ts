import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { InvitationSearchRefusedError, searchInvitations } from '../../src/calendar/sync/invitation-search';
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

// PLAN-9/TK-11, DSN-2/CMP-03, RZ-08, RZ-09, RZ-10: đồng bộ lời mời, đường chính. PostgreSQL thật, máy chủ Gmail và Calendar giả qua HTTP thật.
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const ORGANIZER = 'nguoi-to-chuc@example.com';
const K = 'khach-k@example.com';
const L = 'khach-l@example.com';
const M = 'nguoi-la@example.com';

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
  extra?: string[];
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
    ...(input.extra ?? []),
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

describe('đồng bộ lời mời, đường chính (PLAN-9/TK-11)', () => {
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let hub: FakeMailbox;
  let hubAddress: string;
  let gmail: GmailMailClient;
  let client: CalendarClient;
  let calendars: AliasCalendarService;
  let sync: InvitationSyncService;
  let hubId: string;
  let a: { id: string; address: string };
  let queries: string[];
  let sequence = 0;

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'inv-sync-'));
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
    hubAddress = testAddress(`hub-sync-${sequence}`);
    hub = gmailFake.addMailbox(hubAddress);
    queries = [];
    gmail = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmailFake.baseUrl, fetch: searchingFetch(() => hub, queries) });
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: calendarFake.baseUrl });
    const config = { company: { timezone: COMPANY_TZ } };
    const repository = new AliasCalendarRepository(pool);
    calendars = new AliasCalendarService(repository, client, config);
    sync = new InvitationSyncService(pool, repository, config, calendars, client, gmail);
    hubId = await seedHub(pool, { address: hubAddress });
    a = (await seedAccount(pool, { hubId, address: testAddress(`alias-a-${sequence}`) })).account;
  });

  const ref = { flow: GOOGLE_FLOW.hub, mailbox: '' };
  const eventsOf = async (accountId: string): Promise<CalendarEvent[]> => {
    const { calendarId } = await calendars.ensure(accountId);
    return (await client.listEvents({ ...ref, mailbox: hubAddress }, calendarId, { singleEvents: false })).items;
  };
  const invite = (to: string[], extra: Partial<MailInput> = {}, labelIds?: string[]) =>
    hub.deliver({
      raw: invitationMail({ to, ics: ics({ method: 'REQUEST', uid: 'uid-1@example.com', attendees: [...to.map((email) => ({ email })), { email: K }, { email: L }] }), ...extra }),
      ...(labelIds ? { labelIds } : {}),
    });

  it('SPEC-8/AC-20 lời mời từ tài khoản ngoài gửi tới A; A đồng bộ: sự kiện hiện trên lịch A, không trên lịch hub, giữ người tổ chức ngoài', async () => {
    invite([a.address]);
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 1, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
    const events = await eventsOf(a.id);
    expect(events).toHaveLength(1);
    expect(events[0]!.iCalUID).toBe('uid-1@example.com');
    expect(events[0]!.organizer?.email).toBe(ORGANIZER);
    const { calendarId } = await calendars.ensure(a.id);
    expect(events[0]!.attendees?.map((x) => x.email)).toContain(calendarId);
    const imports = calendarFake.calls.filter((call) => call.operation === 'events.import');
    expect(imports).toHaveLength(1);
    expect(imports[0]!.path).toContain(encodeURIComponent(calendarId));
    expect(imports[0]!.path).not.toContain('primary');
    const guests = await pool.query<{ address: string }>('SELECT address FROM event_guest WHERE account_id = $1 ORDER BY address', [a.id]);
    expect(guests.rows.map((row) => row.address)).toEqual([a.address, K, L].sort());
  });

  it('SPEC-8/AC-21 sự kiện đã nhập; khách K gửi phản hồi Accepted; A đồng bộ: chỉ câu trả lời của K đổi', async () => {
    invite([a.address]);
    await sync.syncAlias(a.id);
    const before = (await eventsOf(a.id))[0]!;
    hub.deliver({ raw: invitationMail({ from: K, to: [a.address], ics: ics({ method: 'REPLY', uid: 'uid-1@example.com', attendees: [{ email: K, partstat: 'ACCEPTED' }] }) }) });
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 0, updatedAnswers: 1, cancelled: 0, failed: 0, fromSpam: 0 });
    const after = (await eventsOf(a.id))[0]!;
    const answers = (event: CalendarEvent) => Object.fromEntries((event.attendees ?? []).map((x) => [x.email, x.responseStatus]));
    expect(answers(after)).toEqual({ ...answers(before), [K]: 'accepted' });
    expect(answers(before)[K]).toBe('needsAction');
    expect({ ...after, attendees: undefined }).toEqual({ ...before, attendees: undefined });
  });

  it('SPEC-8/AC-22 phản hồi nêu 2 người tham dự, hoặc nêu người không phải khách; A đồng bộ: phản hồi bị bỏ qua; sự kiện không đổi', async () => {
    invite([a.address]);
    await sync.syncAlias(a.id);
    const before = (await eventsOf(a.id))[0]!;
    const two = [{ email: K, partstat: 'ACCEPTED' }, { email: L, partstat: 'DECLINED' }];
    hub.deliver({ raw: invitationMail({ from: K, to: [a.address], ics: ics({ method: 'REPLY', uid: 'uid-1@example.com', attendees: two }) }) });
    hub.deliver({ raw: invitationMail({ from: M, to: [a.address], ics: ics({ method: 'REPLY', uid: 'uid-1@example.com', attendees: [{ email: M, partstat: 'ACCEPTED' }] }) }) });
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
    expect(calendarFake.callCount('events.patch')).toBe(0);
    expect((await eventsOf(a.id))[0]).toEqual(before);
  });

  it('SPEC-8/AC-76 sự kiện nhập 10:00 ngày 12/11; người tổ chức gửi bản sửa cùng uid dời sang 15:00; A đồng bộ: sự kiện còn một bản, hiện 15:00 ngày 12/11', async () => {
    invite([a.address]);
    await sync.syncAlias(a.id);
    expect(new Date((await eventsOf(a.id))[0]!.start!.dateTime!).toISOString()).toBe('2026-11-12T03:00:00.000Z');
    const moved = ics({ method: 'REQUEST', uid: 'uid-1@example.com', sequence: 1, start: '20261112T150000', end: '20261112T160000', attendees: [{ email: a.address }, { email: K }] });
    hub.deliver({ raw: invitationMail({ to: [a.address], ics: moved }) });
    await sync.syncAlias(a.id);
    const events = await eventsOf(a.id);
    expect(events).toHaveLength(1);
    // 15:00 ngày 12/11 theo múi giờ công ty (UTC+7).
    expect(new Date(events[0]!.start!.dateTime!).toISOString()).toBe('2026-11-12T08:00:00.000Z');
  });

  it('SPEC-8/AC-23 sự kiện đã nhập; người tổ chức gửi lệnh hủy cùng uid; A đồng bộ: sự kiện biến khỏi lịch', async () => {
    invite([a.address]);
    await sync.syncAlias(a.id);
    expect(await eventsOf(a.id)).toHaveLength(1);
    hub.deliver({ raw: invitationMail({ to: [a.address], ics: ics({ method: 'CANCEL', uid: 'uid-1@example.com', sequence: 1, attendees: [{ email: a.address }] }) }) });
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 0, updatedAnswers: 0, cancelled: 1, failed: 0, fromSpam: 0 });
    expect(await eventsOf(a.id)).toEqual([]);
  });

  it('SPEC-8/AC-26 lời mời gửi tới A nằm trong Sent, Drafts, Trash, hoặc chỉ gửi tới alias B cùng hub; A đồng bộ: không lời mời nào được nhập', async () => {
    const b = (await seedAccount(pool, { hubId, address: testAddress(`alias-b-${sequence}`) })).account;
    // Địa chỉ chứa địa chỉ của A như chuỗi con: Gmail khớp lỏng, app lọc lại đúng địa chỉ.
    const lookalike = `x${a.address}`;
    invite([a.address], {}, ['SENT']);
    invite([a.address], {}, ['DRAFT']);
    invite([a.address], {}, ['TRASH']);
    invite([b.address]);
    invite([b.address], { deliveredTo: [a.address] });
    invite([lookalike]);
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
    expect(await eventsOf(a.id)).toEqual([]);
    expect(calendarFake.callCount('events.import')).toBe(0);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('{in:inbox in:spam}');
    expect(queries[0]).toContain(`{to:"${a.address}" cc:"${a.address}"}`);
  });

  it('SPEC-8/AC-26 lời mời tới A ở Cc trong Inbox vẫn được nhập', async () => {
    const b = (await seedAccount(pool, { hubId, address: testAddress(`alias-b-${sequence}`) })).account;
    invite([b.address], { cc: [a.address] });
    expect((await sync.syncAlias(a.id)).created).toBe(1);
  });

  it('SPEC-8/AC-27 địa chỉ alias rỗng; đồng bộ chạy: bị từ chối trước khi đọc hộp thư', async () => {
    for (const alias of ['', '   ']) {
      await expect(searchInvitations(gmail, { flow: GOOGLE_FLOW.hub, mailbox: hubAddress }, alias)).rejects.toBeInstanceOf(InvitationSearchRefusedError);
    }
    expect(gmailFake.calls).toEqual([]);
    expect(queries).toEqual([]);
  });

  it('SPEC-8/AC-28 1 lời mời tới A bị xếp vào Spam; A đồng bộ: sự kiện được nhập, đánh dấu từ Spam; tóm tắt ghi 1 từ Spam', async () => {
    invite([a.address], {}, ['SPAM']);
    const summary = await sync.syncAlias(a.id);
    expect(summary).toEqual({ created: 1, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 1 });
    const events = await eventsOf(a.id);
    expect(events).toHaveLength(1);
    expect(events[0]!.extendedProperties?.private?.fromSpam).toBe('1');
  });

  it('SPEC-8/AC-29 1 lời mời mới; A đồng bộ hai lần: đúng 1 sự kiện', async () => {
    const message = invite([a.address]);
    expect((await sync.syncAlias(a.id)).created).toBe(1);
    expect(await sync.syncAlias(a.id)).toEqual({ created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 });
    expect(await eventsOf(a.id)).toHaveLength(1);
    expect(calendarFake.callCount('events.import')).toBe(1);
    const applied = await pool.query('SELECT gmail_message_id, status FROM calendar_applied_invitation WHERE account_id = $1', [a.id]);
    expect(applied.rows).toEqual([{ gmail_message_id: message.id, status: 'applied' }]);
  });

  it('SPEC-8/AC-30 alias A và B cùng hub được mời trong một thư; A đồng bộ rồi B đồng bộ: cả hai lịch có sự kiện', async () => {
    const b = (await seedAccount(pool, { hubId, address: testAddress(`alias-b-${sequence}`) })).account;
    invite([a.address, b.address]);
    await sync.syncAlias(a.id);
    await sync.syncAlias(b.id);
    expect(await eventsOf(a.id)).toHaveLength(1);
    expect(await eventsOf(b.id)).toHaveLength(1);
  });

  it('SPEC-8/AC-87 địa chỉ alias chứa ký tự "/"; alias khác cùng hub cùng được mời; alias B đồng bộ trước, rồi alias A đồng bộ: mỗi alias có bản ghi áp riêng và cả hai lịch có sự kiện', async () => {
    const slash = (await seedAccount(pool, { hubId, address: testAddress(`alias/a-${sequence}`) })).account;
    const b = (await seedAccount(pool, { hubId, address: testAddress(`alias-b-${sequence}`) })).account;
    const message = invite([slash.address], { cc: [b.address] });
    await sync.syncAlias(b.id);
    await sync.syncAlias(slash.id);
    expect(await eventsOf(slash.id)).toHaveLength(1);
    expect(await eventsOf(b.id)).toHaveLength(1);
    const applied = await pool.query<{ account_id: string }>('SELECT account_id FROM calendar_applied_invitation WHERE gmail_message_id = $1 ORDER BY account_id', [message.id]);
    expect(applied.rows.map((row) => row.account_id)).toEqual([slash.id, b.id].sort());
  });

  it('SPEC-8/AC-97 lời mời có ATTACH link Drive; A đồng bộ: sự kiện mang attachments, import gửi supportsAttachments=true; cập nhật bỏ tệp thì sự kiện hết tệp', async () => {
    const attach = 'ATTACH;FILENAME=Agenda.pdf;FMTTYPE=application/pdf:https://drive.google.com/file/d/1';
    const mail = (sequence: number, extra: string[]) =>
      hub.deliver({ raw: invitationMail({ to: [a.address], ics: ics({ method: 'REQUEST', uid: 'uid-att@example.com', sequence, attendees: [{ email: a.address }], extra }) }) });
    mail(0, [attach]);
    await sync.syncAlias(a.id);
    const [event] = await eventsOf(a.id);
    expect(event!.attachments).toEqual([{ title: 'Agenda.pdf', mimeType: 'application/pdf', fileUrl: 'https://drive.google.com/file/d/1' }]);
    const imports = calendarFake.calls.filter((call) => call.operation === 'events.import');
    expect(imports.at(-1)!.query.supportsAttachments).toBe('true');

    mail(1, []);
    await sync.syncAlias(a.id);
    expect((await eventsOf(a.id))[0]!.attachments ?? []).toEqual([]);
  });
});
