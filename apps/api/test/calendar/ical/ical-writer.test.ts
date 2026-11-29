import { describe, expect, it } from 'vitest';
import { buildCalendarMessage, type OutgoingEvent } from '../../../src/calendar/ical/ical-writer';
import { readInvitations } from '../../../src/calendar/ical/ical-reader';

const ALIAS = 'sales@inapps.net';
const NOW = new Date('2026-11-05T03:00:00Z');
// 200 ký tự tiếng Việt có dấu (nhiều byte mỗi ký tự), kèm dấu phẩy và chấm phẩy cần escape.
const TITLE_200 = 'Họp đánh giá tiến độ, kế hoạch; ngân sách quý bốn ở Đà Nẵng '.repeat(4).slice(0, 200);

const event = (overrides: Partial<OutgoingEvent> = {}): OutgoingEvent => ({
  uid: 'evt-123@inapps.net',
  sequence: 0,
  summary: TITLE_200,
  description: 'Mô tả cuộc họp',
  location: 'Phòng 3',
  start: { allDay: false, instant: '2026-11-12T03:00:00.000Z' },
  end: { allDay: false, instant: '2026-11-12T04:00:00.000Z' },
  attendees: [{ email: 'khach@example.com', name: 'Khách, Một' }],
  ...overrides,
});

const lines = (calendar: string): string[] => calendar.split('\r\n').filter((line) => line !== '');
const b64u = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');

describe('iCalendar writer', () => {
  it('SPEC-8/AC-15 sự kiện có tiêu đề tiếng Việt 200 ký tự, app gửi lời mời: tiêu đề tới nguyên vẹn; tiêu đề thư bắt đầu bằng "Invitation:"; không dòng nào của phần lịch quá 75 byte; có cấu trúc để Gmail và Outlook hiện nút Accept/Decline', async () => {
    expect(TITLE_200).toHaveLength(200);
    const message = buildCalendarMessage({ method: 'REQUEST', organizer: ALIAS, event: event(), now: NOW });

    expect(message.subject.startsWith('Invitation:')).toBe(true);
    expect(message.subject).toBe(`Invitation: ${TITLE_200}`);
    for (const line of lines(message.calendar)) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
    // Không gập giữa một ký tự nhiều byte: không dòng nào chứa ký tự thay thế.
    expect(message.calendar).not.toContain('�');

    // Cấu trúc mà Gmail và Outlook cần để hiện Accept/Decline (kiểm thật trên client ở PLAN-9/TK-22).
    expect(message.calendarContentType).toBe('text/calendar; charset=UTF-8; method=REQUEST');
    expect(message.calendar).toContain('\r\nMETHOD:REQUEST\r\n');
    expect(message.calendar.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(message.text).toContain(TITLE_200);

    const [read] = await readInvitations({ mimeType: 'text/calendar', body: { data: b64u(message.calendar) } }, async () => '', 'Asia/Ho_Chi_Minh');
    expect(read.summary).toBe(TITLE_200);
    expect(read.organizer.email).toBe(ALIAS);
    expect(read.attendees).toEqual([{ email: 'khach@example.com', name: 'Khách, Một', partstat: 'NEEDS-ACTION' }]);
    expect(read.start).toMatchObject({ timeZone: 'UTC', dateTime: '2026-11-12T03:00:00' });
  });

  it('SPEC-8/AC-15 tiền tố tiêu đề theo loại thư: Updated:, Cancelled:, Accepted:, Declined:, Tentative:', () => {
    const updated = buildCalendarMessage({ method: 'REQUEST', organizer: ALIAS, event: event({ sequence: 1, summary: 'Họp' }), now: NOW });
    expect(updated.subject).toBe('Updated: Họp');

    const cancelled = buildCalendarMessage({ method: 'CANCEL', organizer: ALIAS, event: event({ summary: 'Họp' }), now: NOW });
    expect(cancelled.subject).toBe('Cancelled: Họp');
    expect(cancelled.calendarContentType).toBe('text/calendar; charset=UTF-8; method=CANCEL');
    expect(cancelled.calendar).toContain('\r\nSTATUS:CANCELLED\r\n');

    const partstats = [
      ['ACCEPTED', 'Accepted: Họp'],
      ['DECLINED', 'Declined: Họp'],
      ['TENTATIVE', 'Tentative: Họp'],
    ] as const;
    for (const [partstat, subject] of partstats) {
      const reply = buildCalendarMessage({
        method: 'REPLY',
        organizer: 'hoa.le@example.org',
        event: event({ summary: 'Họp' }),
        reply: { attendee: ALIAS, partstat },
        now: NOW,
      });
      expect(reply.subject).toBe(subject);
      expect(reply.calendarContentType).toBe('text/calendar; charset=UTF-8; method=REPLY');
      expect(reply.calendar).toContain(`PARTSTAT=${partstat}`);
    }
  });

  it('SPEC-8/AC-48 sự kiện cả ngày ghi VALUE=DATE với ngày kết thúc không tính', () => {
    const message = buildCalendarMessage({
      method: 'REQUEST',
      organizer: ALIAS,
      event: event({ summary: 'Nghỉ', start: { allDay: true, date: '2026-08-12' }, end: { allDay: true, date: '2026-08-14' } }),
      now: NOW,
    });
    expect(message.calendar).toContain('\r\nDTSTART;VALUE=DATE:20260812\r\n');
    expect(message.calendar).toContain('\r\nDTEND;VALUE=DATE:20260814\r\n');
  });

  it('SPEC-8/AC-43 A tạo sự kiện hằng tuần 4 lần có 1 khách, lưu: khách nhận 1 lời mời cho cả chuỗi (RRULE:FREQ=WEEKLY;COUNT=4 trong VEVENT)', () => {
    const message = buildCalendarMessage({ method: 'REQUEST', organizer: ALIAS, event: event({ rrule: 'RRULE:FREQ=WEEKLY;COUNT=4' }), now: NOW });
    const unfolded = message.calendar.replace(/\r\n[ \t]/g, '');
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(unfolded).toContain('\r\nRRULE:FREQ=WEEKLY;COUNT=4\r\n');
    expect(unfolded).not.toContain('RECURRENCE-ID');
  });

  it('SPEC-8/AC-57 A tạo sự kiện có chọn Meet và 1 khách, lưu: lời mời có nút Join (thuộc tính hội nghị) và link đúng một lần trong mô tả', () => {
    const url = 'https://meet.google.com/abc-defg-hij';
    const message = buildCalendarMessage({
      method: 'REQUEST',
      organizer: ALIAS,
      event: event({ description: `Mô tả cuộc họp\n\n${url}`, meetUrl: url }),
      now: NOW,
    });
    for (const line of lines(message.calendar)) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    const unfolded = message.calendar.replace(/\r\n[ \t]/g, '');
    expect(unfolded).toContain(`\r\nCONFERENCE;VALUE=URI;FEATURE=VIDEO;LABEL=Google Meet:${url}\r\n`);
    expect(unfolded).toContain(`\r\nX-GOOGLE-CONFERENCE:${url}\r\n`);
    const description = unfolded.split('\r\n').find((line) => line.startsWith('DESCRIPTION:'))!;
    expect(description.split(url)).toHaveLength(2);
    expect(message.text.split(url)).toHaveLength(2);
  });
  it('SPEC-8/AC-132 sự kiện gắn "Agenda.pdf": lời mời mang tệp đó (ATTACH có FILENAME, FMTTYPE và link Drive)', async () => {
    const url = 'https://drive.google.com/file/d/f1/view?usp=drivesdk';
    const message = buildCalendarMessage({ method: 'REQUEST', organizer: ALIAS, event: event({ attachments: [{ url, title: 'Agenda.pdf', mimeType: 'application/pdf' }] }), now: NOW });
    const unfolded = message.calendar.replace(/\r\n[ \t]/g, '');
    expect(unfolded).toContain(`\r\nATTACH;FILENAME=Agenda.pdf;FMTTYPE=application/pdf:${url}\r\n`);
    const [read] = await readInvitations({ mimeType: 'text/calendar', body: { data: b64u(message.calendar) } }, async () => '', 'Asia/Ho_Chi_Minh');
    expect(read!.attachments).toEqual([{ title: 'Agenda.pdf', mimeType: 'application/pdf', fileUrl: url }]);
  });
});
