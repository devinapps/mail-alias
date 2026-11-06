import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CalendarMailer, SendAsMissingError } from '../../src/calendar/mailer/calendar-mailer';
import { calendarRecipients } from '../../src/calendar/mailer/recipients';
import type { CalendarMessageInput } from '../../src/calendar/ical/ical-writer';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';

// PLAN-9/TK-07, DSN-2/CMP-07, RZ-04, RZ-06, RZ-07: thư lịch gửi từ alias qua send-as của hub, tới Gmail giả bằng client thật.
const HUB = testAddress('hub-cal');
const ALIAS_A = testAddress('alias-a');
const ALIAS_B = testAddress('alias-b');
const OUTSIDE = testAddress('khach-ngoai');
const CALENDAR_ID = 'c_0123abcd@group.calendar.google.com';
const HUB_REF = { flow: GOOGLE_FLOW.hub, mailbox: HUB } as const;

const event = (sequence: number, guests: string[]): CalendarMessageInput => ({
  method: 'REQUEST',
  organizer: ALIAS_A,
  now: new Date('2026-11-05T00:00:00Z'),
  event: {
    uid: 'evt-1@mailalias',
    sequence,
    summary: 'Họp nhóm',
    start: { allDay: false, instant: '2026-11-10T02:00:00Z' },
    end: { allDay: false, instant: '2026-11-10T03:00:00Z' },
    attendees: guests.map((email) => ({ email })),
  },
});

interface Part {
  headers: Map<string, string>;
  body: string;
}

const parseHeaders = (head: string): Map<string, string> => {
  const map = new Map<string, string>();
  let last = '';
  for (const line of head.split('\r\n')) {
    if (/^[ \t]/.test(line)) map.set(last, `${map.get(last)!}${line}`);
    else {
      last = line.slice(0, line.indexOf(':')).toLowerCase();
      map.set(last, line.slice(line.indexOf(':') + 1).trim());
    }
  }
  return map;
};

// RFC 2047: giải các encoded-word base64.
const decodeWords = (value: string): string =>
  value.replace(/\s+(?==\?)/g, '').replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, b64: string) => Buffer.from(b64, 'base64').toString('utf8'));

const split = (raw: string): Part => {
  const at = raw.indexOf('\r\n\r\n');
  return { headers: parseHeaders(raw.slice(0, at)), body: raw.slice(at + 4) };
};

// Phần con của multipart/alternative, thân base64 đã giải.
const parts = (raw: string): Part[] => {
  let top = split(raw);
  // SPEC-8/AC-15: lời mời là multipart/mixed; phần alternative là phần con đầu tiên.
  if ((top.headers.get('content-type') ?? '').includes('multipart/mixed')) {
    const mixed = /boundary="([^"]+)"/.exec(top.headers.get('content-type')!)![1]!;
    top = split(top.body.split(`--${mixed}`)[1]!.replace(/^\r\n/, ''));
  }
  const boundary = /boundary="([^"]+)"/.exec(top.headers.get('content-type') ?? '')![1]!;
  return top.body
    .split(`--${boundary}`)
    .slice(1, -1)
    .map((chunk) => split(chunk.replace(/^\r\n/, '')))
    .map((part) => ({ headers: part.headers, body: Buffer.from(part.body.replace(/\s+/g, ''), 'base64').toString('utf8') }));
};

const fake = new FakeGmail();
let mailer: CalendarMailer;

beforeAll(async () => {
  await fake.start();
  mailer = new CalendarMailer(new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl }));
});

afterAll(async () => {
  await fake.stop();
});

beforeEach(() => {
  fake.reset();
  fake.addMailbox(HUB).setSendAs([{ sendAsEmail: ALIAS_A, verificationStatus: 'accepted' }]);
});

const send = (guests: string[], sequence = 0) =>
  mailer.send({ ref: HUB_REF, alias: { address: ALIAS_A, displayName: 'Alias A' }, calendarId: CALENDAR_ID, guests, message: event(sequence, guests) });

describe('Calendar mailer', () => {
  it('SPEC-8/AC-09 A tạo sự kiện với 1 khách ngoài: đúng 1 thư; From, người tổ chức và Reply-To là địa chỉ A, không có địa chỉ hub', async () => {
    await send([OUTSIDE]);

    const sent = fake.mailbox(HUB).sent;
    expect(sent).toHaveLength(1);
    const raw = sent[0]!.raw;
    const top = split(raw);
    expect(top.headers.get('from')).toContain(`<${ALIAS_A}>`);
    expect(top.headers.get('reply-to')).toBe(ALIAS_A);
    expect(top.headers.get('to')).toBe(OUTSIDE);
    expect(decodeWords(top.headers.get('subject')!)).toBe('Invitation: Họp nhóm');
    expect(top.headers.get('content-type')).toContain('multipart/mixed');
    const [text, calendar] = parts(raw);
    expect(text!.headers.get('content-type')).toContain('text/plain');
    expect(calendar!.headers.get('content-type')).toBe('text/calendar; charset=UTF-8; method=REQUEST');
    expect(calendar!.body).toContain(`ORGANIZER:mailto:${ALIAS_A}`);
    const decoded = [raw, ...parts(raw).map((p) => p.body)].join('\n').toLowerCase();
    expect(decoded).not.toContain(HUB.toLowerCase());
  });

  // Gmail API bỏ phần text/calendar nằm trong multipart/alternative khi gửi (thư tới chỉ còn text/plain), nên Gmail người nhận không có nút
  // Accept/Decline. Lời mời phải đi kèm thêm tệp invite.ics (application/ics) trong multipart/mixed, tệp đính kèm Gmail giữ nguyên.
  it('SPEC-8/AC-15 lời mời là multipart/mixed: phần alternative (text/plain + text/calendar method=REQUEST) và tệp invite.ics application/ics cùng nội dung iCalendar', async () => {
    await send([OUTSIDE]);
    const raw = fake.mailbox(HUB).sent[0]!.raw;
    const top = split(raw);
    expect(top.headers.get('content-type')).toContain('multipart/mixed');
    const boundary = /boundary="([^"]+)"/.exec(top.headers.get('content-type')!)![1]!;
    const children = top.body.split(`--${boundary}`).slice(1, -1).map((chunk) => split(chunk.replace(/^\r\n/, '')));
    expect(children).toHaveLength(2);
    const alternative = `${[...children[0]!.headers].map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${children[0]!.body}`;
    expect(children[0]!.headers.get('content-type')).toContain('multipart/alternative');
    const [text, calendar] = parts(alternative);
    expect(text!.headers.get('content-type')).toContain('text/plain');
    expect(calendar!.headers.get('content-type')).toBe('text/calendar; charset=UTF-8; method=REQUEST');
    const attachment = children[1]!;
    expect(attachment.headers.get('content-type')).toBe('application/ics; name="invite.ics"');
    expect(attachment.headers.get('content-disposition')).toBe('attachment; filename="invite.ics"');
    const ics = Buffer.from(attachment.body.replace(/\s+/g, ''), 'base64').toString('utf8');
    expect(ics).toBe(calendar!.body);
    expect(ics).toContain('METHOD:REQUEST');
  });

  it('SPEC-8/AC-45 múi giờ công ty Asia/Ho_Chi_Minh: phần chữ của lời mời ghi giờ theo múi giờ công ty (09:00 – 10:00, 10/11/2026), không phải giờ UTC', async () => {
    const vn = new CalendarMailer(new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl }), 'Asia/Ho_Chi_Minh');
    await vn.send({ ref: HUB_REF, alias: { address: ALIAS_A, displayName: 'Alias A' }, calendarId: CALENDAR_ID, guests: [OUTSIDE], message: event(0, [OUTSIDE]) });
    const [text] = parts(fake.mailbox(HUB).sent[0]!.raw);
    expect(text!.body).toContain('09:00 – 10:00, 10/11/2026 (Asia/Ho_Chi_Minh)');
    expect(text!.body).not.toContain('T02:00:00');
  });

  it('SPEC-8/AC-13 alias A không có send-as trên hub, lưu "Họp nhóm" có 1 khách: lỗi "Alias chưa sẵn sàng gửi thư, liên hệ admin", không thư nào đi từ địa chỉ hub', async () => {
    fake.mailbox(HUB).setSendAs([]);

    const error = await mailer.assertCanSend(HUB_REF, ALIAS_A).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SendAsMissingError);
    expect((error as SendAsMissingError).getStatus()).toBe(409);
    expect((error as SendAsMissingError).details).toEqual({ message: 'Alias chưa sẵn sàng gửi thư, liên hệ admin' });

    await expect(send([OUTSIDE])).rejects.toBeInstanceOf(SendAsMissingError);
    expect(fake.callCount('messages.send')).toBe(0);
    expect(fake.mailbox(HUB).sent).toHaveLength(0);
  });

  it('SPEC-8/AC-14 A tạo sự kiện có khách: không khách nào nhận thư từ địa chỉ hub', async () => {
    await send([OUTSIDE, ALIAS_B]);

    const sent = fake.mailbox(HUB).sent;
    expect(sent).toHaveLength(2);
    for (const message of sent) {
      const from = split(message.raw).headers.get('from')!.toLowerCase();
      expect(from).toContain(ALIAS_A);
      expect(from).not.toContain(HUB.toLowerCase());
    }
  });

  it('SPEC-8/AC-14 không có khách nhận thư thì không gửi thư nào', async () => {
    await send([HUB, ALIAS_A]);
    expect(fake.callCount('messages.send')).toBe(0);
  });

  it('SPEC-8/AC-17 A mời alias B cùng hub rồi sửa: B nhận bản sửa; hộp thư hub, địa chỉ nội bộ của lịch và chính A không nhận thư lịch nào', async () => {
    await send([ALIAS_B, HUB.toUpperCase(), CALENDAR_ID.toUpperCase(), 'Alias-A@Example.Invalid'], 1);

    const sent = fake.mailbox(HUB).sent;
    expect(sent).toHaveLength(1);
    const top = split(sent[0]!.raw);
    expect(top.headers.get('to')).toBe(ALIAS_B);
    expect(decodeWords(top.headers.get('subject')!)).toBe('Updated: Họp nhóm');
    const calendar = parts(sent[0]!.raw)[1]!.body.toLowerCase();
    expect(calendar).toContain(`attendee`);
    expect(calendar).not.toContain(HUB.toLowerCase());
    expect(calendar).not.toContain(CALENDAR_ID.toLowerCase());
  });

  it('SPEC-8/AC-17 lọc người nhận sau toLowerCase(), bỏ trùng', () => {
    expect(calendarRecipients([ALIAS_B, ALIAS_B.toUpperCase(), HUB.toUpperCase(), CALENDAR_ID, ALIAS_A.toUpperCase(), OUTSIDE], { alias: ALIAS_A, hub: HUB, calendarId: CALENDAR_ID })).toEqual([ALIAS_B, OUTSIDE]);
  });
});
