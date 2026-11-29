import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GmailPayload } from '../../../src/google/gmail-mail.types';
import { readInvitations, type EventTime } from '../../../src/calendar/ical/ical-reader';

const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const sample = (name: string): string => readFileSync(join(__dirname, 'samples', name), 'utf8');
const b64u = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const header = (name: string, value: string) => ({ name, value });

// Giờ mà người dùng thấy ở một múi giờ cho trước, dạng HH:mm.
const shownAt = (time: EventTime, timeZone: string): string => {
  if (time.allDay) throw new Error('không phải sự kiện có giờ');
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(time.instant));
};

const noAttachments = async (): Promise<string> => {
  throw new Error('không có tệp đính kèm');
};

// Thư Google: text/calendar inline trong multipart/alternative và cùng nội dung ở tệp invite.ics.
const googlePayload = (ics: string): GmailPayload => ({
  mimeType: 'multipart/mixed',
  parts: [
    {
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/plain', body: { data: b64u('Bạn được mời') } },
        { mimeType: 'text/html', body: { data: b64u('<p>Bạn được mời</p>') } },
        { mimeType: 'text/calendar', headers: [header('Content-Type', 'text/calendar; charset="UTF-8"; method=REQUEST')], body: { data: b64u(ics) } },
      ],
    },
    { mimeType: 'application/ics', filename: 'invite.ics', body: { attachmentId: 'att-google-1' } },
  ],
});

// Thư Outlook: text/calendar là phần thay thế cuối của multipart/alternative.
const outlookPayload = (ics: string): GmailPayload => ({
  mimeType: 'multipart/alternative',
  parts: [
    { mimeType: 'text/plain', body: { data: b64u('Review') } },
    { mimeType: 'text/calendar', headers: [header('Content-Type', 'text/calendar; charset="utf-8"; method=REQUEST')], body: { data: b64u(ics) } },
  ],
});

// Thư Apple Mail: tệp .ics đính kèm lồng sâu, nội dung phải tải theo attachmentId.
const applePayload = (): GmailPayload => ({
  mimeType: 'multipart/mixed',
  parts: [
    { mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/plain', body: { data: b64u('Lời mời') } }] },
    { mimeType: 'multipart/mixed', parts: [{ mimeType: 'text/calendar', filename: 'iCal-20261105-050100.ics', body: { attachmentId: 'att-apple-1' } }] },
  ],
});

const singleIcs = (ics: string): GmailPayload => ({ mimeType: 'text/calendar', body: { data: b64u(ics) } });

describe('iCalendar reader', () => {
  it('SPEC-8/AC-24 lời mời mẫu thật từ Google Calendar, Outlook, Apple Calendar: cả ba nhập đúng tiêu đề, giờ, người tổ chức, khách; tên có dấu phẩy trong ngoặc và ký tự escape không làm hỏng trường', async () => {
    const google = await readInvitations(googlePayload(sample('google-invite.ics')), async () => b64u(sample('google-invite.ics')), COMPANY_TZ);
    expect(google).toHaveLength(1);
    expect(google[0]).toMatchObject({
      method: 'REQUEST',
      uid: '7kukuqrfedlm2f9t2vo6s6dk9a@google.com',
      summary: 'Họp kế hoạch, quý 4',
      location: 'Phòng 3, Tầng 5',
      description: 'Chương trình: báo cáo, kế hoạch; chốt ngân sách\nLink họp: https://meet.google.com/abc-defg-hij',
      organizer: { email: 'minh.tran@example.com', name: 'Trần Minh' },
      start: { allDay: false, dateTime: '2026-11-12T10:00:00', timeZone: 'Asia/Ho_Chi_Minh' },
      end: { allDay: false, dateTime: '2026-11-12T11:00:00', timeZone: 'Asia/Ho_Chi_Minh' },
    });
    expect(google[0].attendees).toEqual([
      { email: 'minh.tran@example.com', name: 'Trần Minh', partstat: 'ACCEPTED' },
      { email: 'sales@inapps.net', name: 'Nguyễn, An', partstat: 'NEEDS-ACTION' },
    ]);

    const outlook = await readInvitations(outlookPayload(sample('outlook-invite.ics')), noAttachments, COMPANY_TZ);
    expect(outlook).toHaveLength(1);
    expect(outlook[0]).toMatchObject({
      summary: 'Review hợp đồng; bản cuối',
      organizer: { email: 'hoa.le@example.org', name: 'Lê, Hoa' },
      start: { allDay: false, dateTime: '2026-11-12T09:00:00', timeZone: 'Asia/Bangkok' },
      end: { allDay: false, dateTime: '2026-11-12T09:30:00', timeZone: 'Asia/Bangkok' },
    });
    expect(outlook[0].attendees.map((a) => [a.email, a.name])).toEqual([
      ['sales@inapps.net', 'sales@inapps.net'],
      ['binh.pham@example.org', 'Phạm, Bình'],
    ]);

    const loaded: string[] = [];
    const apple = await readInvitations(
      applePayload(),
      async (id) => {
        loaded.push(id);
        return b64u(sample('apple-invite.ics'));
      },
      COMPANY_TZ,
    );
    expect(loaded).toEqual(['att-apple-1']);
    expect(apple).toHaveLength(1);
    expect(apple[0]).toMatchObject({
      summary: 'Nghỉ phép, đi Đà Lạt',
      organizer: { email: 'tam.vo@example.net', name: 'Võ, Tâm' },
      start: { allDay: true, date: '2026-08-12' },
    });
    expect(apple[0].attendees.map((a) => [a.email, a.name, a.partstat])).toEqual([
      ['tam.vo@example.net', 'Võ, Tâm', 'ACCEPTED'],
      ['sales@inapps.net', 'sales@inapps.net', 'NEEDS-ACTION'],
    ]);
  });

  it('SPEC-8/AC-25 lời mời Google có cùng sự kiện ở phần inline và tệp .ics: tóm tắt ghi 1 mới, không phải 2', async () => {
    const ics = sample('google-invite.ics');
    const events = await readInvitations(googlePayload(ics), async () => b64u(ics), COMPANY_TZ);
    expect(events).toHaveLength(1);
  });

  it('SPEC-8/AC-25 một lần lặp (RECURRENCE-ID khác) trong cùng thư vẫn là sự kiện riêng', async () => {
    const base = sample('google-invite.ics');
    const occurrence = base.replace('SEQUENCE:0', 'SEQUENCE:0\nRECURRENCE-ID;TZID=Asia/Ho_Chi_Minh:20261119T100000');
    const events = await readInvitations(
      { mimeType: 'multipart/mixed', parts: [singleIcs(base), singleIcs(occurrence)] },
      noAttachments,
      COMPANY_TZ,
    );
    expect(events.map((e) => e.recurrenceId)).toEqual([null, '2026-11-19T10:00:00']);
  });

  it('SPEC-8/AC-46 lời mời Outlook với múi giờ "SE Asia Standard Time" 09:00: sự kiện hiện 09:00', async () => {
    const [event] = await readInvitations(outlookPayload(sample('outlook-invite.ics')), noAttachments, COMPANY_TZ);
    expect(event.start).toMatchObject({ timeZone: 'Asia/Bangkok', dateTime: '2026-11-12T09:00:00' });
    expect(shownAt(event.start, 'Asia/Bangkok')).toBe('09:00');
  });

  it('SPEC-8/AC-47 lời mời có tên múi giờ không biết, 09:00: sự kiện vẫn nhập, 09:00 theo múi giờ công ty', async () => {
    const events = await readInvitations(singleIcs(sample('unknown-tz-invite.ics')), noAttachments, COMPANY_TZ);
    expect(events).toHaveLength(1);
    expect(events[0].start).toMatchObject({ timeZone: COMPANY_TZ, dateTime: '2026-11-12T09:00:00' });
    expect(shownAt(events[0].start, COMPANY_TZ)).toBe('09:00');
  });

  it('SPEC-8/AC-47 giờ floating (không TZID, không Z) dùng múi giờ công ty', async () => {
    const floating = sample('unknown-tz-invite.ics').replace(/;TZID=Mars Olympus Mons Time/g, '');
    const [event] = await readInvitations(singleIcs(floating), noAttachments, COMPANY_TZ);
    expect(event.start).toMatchObject({ timeZone: COMPANY_TZ, dateTime: '2026-11-12T09:00:00' });
  });

  it('SPEC-8/AC-48 lời mời cả ngày 12/8 tới 14/8 (ngày kết thúc không tính): sự kiện ở 12/8 và 13/8, không ở 14/8', async () => {
    const [event] = await readInvitations(applePayload(), async () => b64u(sample('apple-invite.ics')), COMPANY_TZ);
    expect(event.start).toEqual({ allDay: true, date: '2026-08-12' });
    expect(event.end).toEqual({ allDay: true, date: '2026-08-14' });
    expect(event.days).toEqual(['2026-08-12', '2026-08-13']);
  });

  it('SPEC-8/AC-49 lời mời giờ UTC 02:00: sự kiện hiện 09:00 theo múi giờ công ty Asia/Ho_Chi_Minh', async () => {
    const [event] = await readInvitations(singleIcs(sample('utc-invite.ics')), noAttachments, 'Asia/Ho_Chi_Minh');
    expect(event.start).toMatchObject({ timeZone: 'UTC', dateTime: '2026-11-12T02:00:00' });
    expect(shownAt(event.start, 'Asia/Ho_Chi_Minh')).toBe('09:00');
  });
  it('SPEC-8/R-13 chuỗi lặp mang dòng RRULE, EXDATE, RDATE của VEVENT gốc; lần lặp riêng (RECURRENCE-ID) và sự kiện đơn không có', async () => {
    const base = sample('google-invite.ics');
    const series = base.replace('SEQUENCE:0', 'SEQUENCE:0\nRRULE:FREQ=WEEKLY;COUNT=6\nEXDATE;TZID=Asia/Ho_Chi_Minh:20261112T100000\nRDATE;TZID=Asia/Ho_Chi_Minh:20261221T100000');
    const occurrence = base.replace('SEQUENCE:0', 'SEQUENCE:0\nRECURRENCE-ID;TZID=Asia/Ho_Chi_Minh:20261119T100000');
    const events = await readInvitations({ mimeType: 'multipart/mixed', parts: [singleIcs(series), singleIcs(occurrence)] }, noAttachments, COMPANY_TZ);
    expect(events.map((e) => e.recurrence)).toEqual([
      ['RRULE:FREQ=WEEKLY;COUNT=6', 'EXDATE;TZID=Asia/Ho_Chi_Minh:20261112T100000', 'RDATE;TZID=Asia/Ho_Chi_Minh:20261221T100000'],
      [],
    ]);
    const [single] = await readInvitations(singleIcs(base), noAttachments, COMPANY_TZ);
    expect(single.recurrence).toEqual([]);
  });

  it('SPEC-8/AC-103 dòng ATTACH thật của Google (SRC-90#L46) thành tệp đính kèm; ATTACH không phải https bị bỏ', async () => {
    const base = sample('google-invite.ics');
    const withAttach = base.replace(
      'SEQUENCE:0',
      'SEQUENCE:0\r\nATTACH;FILENAME=InApps_Leadership_Operating_Sheet_Q3.xlsx;FMTTYPE=application/vnd.openxmlformats-officedocument.spreadsheetml.sheet:https://drive.google.com/open?id=1jcLptxUs86AlXykaIMtP1CCyeIVjBHrr\r\nATTACH;FILENAME=x.pdf:ftp://drive.google.com/x',
    );
    const [event] = await readInvitations(singleIcs(withAttach), noAttachments, COMPANY_TZ);
    expect(event.attachments).toEqual([
      { title: 'InApps_Leadership_Operating_Sheet_Q3.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileUrl: 'https://drive.google.com/open?id=1jcLptxUs86AlXykaIMtP1CCyeIVjBHrr' },
    ]);
    const [plain] = await readInvitations(singleIcs(base), noAttachments, COMPANY_TZ);
    expect(plain.attachments).toEqual([]);
  });
});
