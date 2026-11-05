import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { CalendarReadService } from '../../src/calendar/calendar-read.service';
import { CalendarWriteService } from '../../src/calendar/calendar-write.service';
import { CalendarMailer, type CalendarMailInput } from '../../src/calendar/mailer/calendar-mailer';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { CalendarClient } from '../../src/google/calendar.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-10, DSN-2/API-07, RZ-18: kết quả một phần và gửi lại qua HTTP thật, PostgreSQL thật, Calendar và Gmail giả.
const PASSWORD = 'Aa1!aaaa';
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const PARTIAL = 'Đã lưu, nhưng gửi lời mời lỗi';
type Fixture = { status?: number; body: Record<string, unknown>; params?: Record<string, string> };
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as Fixture;
const createRequest = fixture('calendar-create.request.json');
const partial = fixture('calendar-create.partial.response.json');
const resendRequest = fixture('calendar-resend.request.json');
const resent = fixture('calendar-resend.response.json');

const header = (raw: string, name: string): string => new RegExp(`^${name}: (.*)$`, 'm').exec(raw)?.[1] ?? '';
// Tiêu đề đã giải mã encoded-word (RFC 2047, dạng B), các dòng gập nối lại.
const subject = (raw: string): string =>
  (/^Subject: (.*(?:\r\n[ \t].*)*)/m.exec(raw)?.[1] ?? '').replace(/\r\n[ \t]/g, ' ').replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/gi, (_, b64: string) => Buffer.from(b64, 'base64').toString('utf8'));

describe('kết quả một phần và gửi lại: POST /api/calendar/events/:id/resend (PLAN-9/TK-10)', () => {
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let read: CalendarReadService;
  let write: CalendarWriteService;
  let mailer: CalendarMailer;
  let hubAddress: string;
  let cookie: string;
  let accountId: string;
  let sequence = 0;
  const K1 = 'k1@example.com';
  const K2 = 'k2@example.com';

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
    const client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: calendarFake.baseUrl });
    const calendars = new AliasCalendarService(new AliasCalendarRepository(pool), client, { company: { timezone: COMPANY_TZ } });
    const config = { company: { timezone: COMPANY_TZ } };
    Object.assign(read as object, { client, calendars, config });
    mailer = new CalendarMailer(new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmailFake.baseUrl }));
    Object.assign(write as object, { client, calendars, mailer, config });
    hubAddress = testAddress(`hub-r${(sequence += 1)}-${Date.now()}`);
    const hubId = await seedHub(pool, { address: hubAddress });
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`alias-r-${sequence}-${Date.now()}`), password: PASSWORD });
    accountId = account.id;
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account.address, password: PASSWORD }) });
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: account.address, verificationStatus: 'accepted' }]);
  });

  const headers = () => ({ 'content-type': 'application/json', cookie });
  const create = (overrides: Record<string, unknown> = {}) =>
    fetch(`${harness.baseUrl}/api/calendar/events`, { method: 'POST', headers: headers(), body: JSON.stringify({ ...createRequest.body, addMeet: false, guests: [K1], ...overrides }) });
  const resend = (id: string) => fetch(`${harness.baseUrl}/api/calendar/events/${id}/resend`, { method: 'POST', headers: headers() });
  const cancel = (id: string) => fetch(`${harness.baseUrl}/api/calendar/events/${id}?scope=all`, { method: 'DELETE', headers: headers() });
  const sentTo = (to: string) => gmailFake.mailbox(hubAddress).sent.filter((mail) => header(mail.raw, 'To') === to);
  const pending = async (eventId: string) =>
    (await pool.query<{ kind: string; recipients: string[] }>('SELECT kind, recipients FROM calendar_pending_email WHERE account_id = $1 AND event_id = $2', [accountId, eventId])).rows;
  const partialCreate = async (): Promise<string> => {
    gmailFake.failNext('messages.send', { status: 400 });
    const response = await create();
    return ((await response.json()) as { event: { id: string } }).event.id;
  };

  it('SPEC-8/AC-53 gửi thư đang lỗi; A tạo sự kiện có khách: thấy "Đã lưu, nhưng gửi lời mời lỗi" thay vì thành công, sự kiện được giữ', async () => {
    gmailFake.failNext('messages.send', { status: 400 });

    const response = await create();

    expect(response.status).toBe(partial.status);
    const body = (await response.json()) as { event: { id: string }; outcome: string; message: string };
    expect(body.outcome).toBe('partial');
    expect(body.message).toBe(PARTIAL);
    expect((await fetch(`${harness.baseUrl}/api/calendar/events/${body.event.id}`, { headers: { cookie } })).status).toBe(200);
    expect(await pending(body.event.id)).toEqual([{ kind: 'request', recipients: [K1] }]);
  });

  it('SPEC-8/AC-54 sự kiện ở kết quả một phần, gửi thư đã hoạt động lại; A bấm Gửi lại: khách nhận lời mời một lần', async () => {
    const id = await partialCreate();
    expect(sentTo(K1)).toHaveLength(0);

    const response = await resend(id);

    expect(response.status).toBe(resent.status);
    expect(await response.json()).toEqual(resent.body);
    expect(sentTo(K1)).toHaveLength(1);
    expect(subject(sentTo(K1)[0]!.raw)).toMatch(/^Invitation:/);
    expect(await pending(id)).toEqual([]);
  });

  it('DSN-2/API-07 contract: request fixtures/calendar-resend.request.json trả fixtures/calendar-resend.response.json', async () => {
    gmailFake.failNext('messages.send', { status: 400 });
    const response = await create();
    const id = ((await response.json()) as { event: { id: string } }).event.id;
    expect(Object.keys(resendRequest.params!)).toEqual(['id']);

    const reply = await resend(id);

    expect(reply.status).toBe(resent.status);
    expect(await reply.json()).toEqual(resent.body);
  });

  it('SPEC-8/AC-91 sự kiện ở kết quả một phần; A bấm Gửi lại hai lần liên tiếp: lần hai bị khóa trong lúc gửi, khách nhận đúng một thư', async () => {
    const id = await partialCreate();
    // Thư đầu chậm để lần bấm thứ hai tới khi lần đầu đang gửi.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let entered!: () => void;
    const started = new Promise<void>((resolve) => (entered = resolve));
    const send = mailer.send.bind(mailer);
    Object.assign(write as object, {
      mailer: Object.assign(Object.create(mailer) as CalendarMailer, {
        send: async (input: CalendarMailInput) => {
          entered();
          await gate;
          return send(input);
        },
      }),
    });

    const first = resend(id);
    await started;
    const second = await resend(id);
    release();
    const one = await first;

    expect(one.status).toBe(200);
    expect(await one.json()).toEqual({ outcome: 'sent' });
    expect(second.status).toBe(409);
    expect(sentTo(K1)).toHaveLength(1);
    // Bấm thêm sau khi đã gửi: không còn thư chờ, không thư nào nữa.
    expect((await resend(id)).status).toBe(404);
    expect(sentTo(K1)).toHaveLength(1);
  });

  it('SPEC-8/AC-92 sự kiện ở kết quả một phần, gửi thư vẫn lỗi; A bấm Gửi lại: vẫn "Đã lưu, nhưng gửi lời mời lỗi" và còn gửi lại được', async () => {
    const id = await partialCreate();
    gmailFake.failNext('messages.send', { status: 400 });

    const response = await resend(id);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ outcome: 'partial', message: PARTIAL });
    expect(await pending(id)).toEqual([{ kind: 'request', recipients: [K1] }]);
    const again = await resend(id);
    expect(await again.json()).toEqual({ outcome: 'sent' });
    expect(sentTo(K1)).toHaveLength(1);
  });

  it('DSN-2/API-07 không có thư chờ: 404', async () => {
    const response = await create();
    const id = ((await response.json()) as { event: { id: string } }).event.id;

    const reply = await resend(id);

    expect(reply.status).toBe(404);
  });

  it('SPEC-8/R-18 sửa mà thư lỗi: partial mang cùng câu, gửi lại gửi bản sửa', async () => {
    const id = ((await (await create()).json()) as { event: { id: string } }).event.id;
    gmailFake.failNext('messages.send', { status: 400 });

    const response = await fetch(`${harness.baseUrl}/api/calendar/events/${id}?scope=all`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ title: 'Họp mới' }) });

    expect(await response.json()).toMatchObject({ outcome: 'partial', message: PARTIAL });
    expect(await pending(id)).toEqual([{ kind: 'update', recipients: [K1] }]);
    expect(await (await resend(id)).json()).toEqual({ outcome: 'sent' });
    expect(subject(sentTo(K1).at(-1)!.raw)).toMatch(/^Updated:/);
  });

  it('SPEC-8/R-06 hủy mà thư CANCEL lỗi: không xóa sự kiện, partial; gửi lại thành công mới xóa', async () => {
    const id = ((await (await create({ guests: [K1, K2] })).json()) as { event: { id: string } }).event.id;
    gmailFake.failNext('messages.send', { status: 400 });

    const response = await cancel(id);

    expect(await response.json()).toEqual({ outcome: 'partial', message: PARTIAL });
    expect(calendarFake.callCount('events.delete')).toBe(0);
    expect(await pending(id)).toEqual([{ kind: 'cancel', recipients: [K1, K2] }]);

    expect(await (await resend(id)).json()).toEqual({ outcome: 'sent' });
    expect(subject(sentTo(K1).at(-1)!.raw)).toMatch(/^Cancelled:/);
    expect(subject(sentTo(K2).at(-1)!.raw)).toMatch(/^Cancelled:/);
    expect(calendarFake.callCount('events.delete')).toBe(1);
    expect((await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie } })).status).toBe(404);
  });
});
