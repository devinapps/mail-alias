import ICAL from 'ical.js';

export type OutgoingTime = { allDay: true; date: string } | { allDay: false; instant: string };

export interface OutgoingAttendee {
  email: string;
  name?: string | null;
  partstat?: string;
}

export interface OutgoingEvent {
  uid: string;
  sequence: number;
  summary: string;
  description?: string | null;
  location?: string | null;
  start: OutgoingTime;
  end: OutgoingTime;
  attendees: OutgoingAttendee[];
  recurrenceId?: OutgoingTime;
  // SPEC-8/R-13: quy tắc lặp của chuỗi, cùng chuỗi API dùng ('RRULE:FREQ=…;COUNT=n' hay 'RRULE:FREQ=…;UNTIL=…').
  rrule?: string | null;
  // SPEC-8/R-20: link Meet, gửi như thuộc tính hội nghị để client hiện nút Join.
  meetUrl?: string | null;
  // SPEC-8/R-29, DSN-2/RZ-29: tệp Drive gắn vào sự kiện, gửi như ATTACH có FILENAME và FMTTYPE.
  attachments?: { url: string; title?: string | null; mimeType?: string | null }[];
}

export type ReplyPartstat = 'ACCEPTED' | 'DECLINED' | 'TENTATIVE';

export type CalendarMessageInput =
  // REQUEST, CANCEL: `organizer` là địa chỉ alias (SPEC-8/R-04).
  | { method: 'REQUEST' | 'CANCEL'; organizer: string; event: OutgoingEvent; now?: Date; timeZone?: string }
  // REPLY: `organizer` là người tổ chức của sự kiện đã nhận, `reply.attendee` là địa chỉ alias đang trả lời.
  | { method: 'REPLY'; organizer: string; event: OutgoingEvent; reply: { attendee: string; partstat: ReplyPartstat }; now?: Date; timeZone?: string };

export interface CalendarMessage {
  subject: string;
  text: string;
  calendar: string;
  calendarContentType: string;
}

const REPLY_PREFIX: Record<ReplyPartstat, string> = { ACCEPTED: 'Accepted:', DECLINED: 'Declined:', TENTATIVE: 'Tentative:' };

// SPEC-8/R-06: tiền tố tiêu đề thư theo loại thư.
function subjectPrefix(input: CalendarMessageInput): string {
  if (input.method === 'REPLY') return REPLY_PREFIX[input.reply.partstat];
  if (input.method === 'CANCEL') return 'Cancelled:';
  return input.event.sequence > 0 ? 'Updated:' : 'Invitation:';
}

function toIcalTime(time: OutgoingTime): ICAL.Time {
  if (time.allDay) return ICAL.Time.fromDateString(time.date);
  return ICAL.Time.fromJSDate(new Date(time.instant), true);
}

function setTime(vevent: ICAL.Component, name: string, time: OutgoingTime): void {
  vevent.addPropertyWithValue(name, toIcalTime(time));
}

function addPerson(vevent: ICAL.Component, name: 'organizer' | 'attendee', email: string, params: Record<string, string>): void {
  const prop = new ICAL.Property(name, vevent);
  prop.setValue(`mailto:${email}`);
  for (const [key, value] of Object.entries(params)) prop.setParameter(key, value);
  vevent.addProperty(prop);
}

// SPEC-8/R-06: không dòng nào quá 75 byte; gập theo byte UTF-8, không cắt giữa một ký tự (RFC 5545 §3.1).
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > 75) {
      out.push(current);
      current = ' ';
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n');
}

function serialize(root: ICAL.Component): string {
  const unfolded = root.toString().replace(/\r?\n[ \t]/g, '');
  return `${unfolded
    .split(/\r?\n/)
    .map(foldLine)
    .join('\r\n')}\r\n`;
}

// SPEC-8/R-20: link Meet đúng một lần trong mô tả.
function withMeet(event: OutgoingEvent): string | null {
  if (!event.meetUrl || event.description?.includes(event.meetUrl)) return event.description ?? null;
  return [event.description, event.meetUrl].filter((part): part is string => !!part).join('\n\n');
}

// SPEC-8/R-14: phần chữ ghi giờ theo múi giờ công ty: "09:00 – 10:00, 10/11/2026 (Asia/Ho_Chi_Minh)"; khác ngày thì ghi ngày ở cả hai đầu.
function whenLine(start: OutgoingTime, end: OutgoingTime, timeZone: string | undefined): string {
  if (timeZone === undefined) {
    const raw = (t: OutgoingTime): string => (t.allDay ? t.date : t.instant);
    return `${raw(start)} – ${raw(end)}`;
  }
  const dmy = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  if (start.allDay || end.allDay) return `${dmy(start.allDay ? start.date : start.instant)} – ${dmy(end.allDay ? end.date : end.instant)}`;
  const parts = (instant: string): { time: string; date: string } => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(instant));
    const get = (type: string): string => p.find((entry) => entry.type === type)?.value ?? '';
    return { time: `${get('hour')}:${get('minute')}`, date: `${get('day')}/${get('month')}/${get('year')}` };
  };
  const a = parts(start.instant);
  const b = parts(end.instant);
  const range = a.date === b.date ? `${a.time} – ${b.time}, ${a.date}` : `${a.time}, ${a.date} – ${b.time}, ${b.date}`;
  return `${range} (${timeZone})`;
}

function plainText(input: CalendarMessageInput, subject: string): string {
  const event = { ...input.event, description: withMeet(input.event) };
  const lines = [subject, '', event.summary, whenLine(event.start, event.end, input.timeZone)];
  if (event.location) lines.push(event.location);
  if (event.description) lines.push('', event.description);
  return lines.join('\n');
}

// SPEC-8/R-06, SPEC-8/R-04: lời mời, cập nhật, hủy và trả lời dạng iCalendar RFC 5545; ORGANIZER là địa chỉ alias (trừ REPLY: alias là ATTENDEE).
export function buildCalendarMessage(input: CalendarMessageInput): CalendarMessage {
  const { method } = input;
  const event = { ...input.event, description: withMeet(input.event) };
  const root = new ICAL.Component(['vcalendar', [], []]);
  root.addPropertyWithValue('prodid', '-//mailAlias//Calendar//EN');
  root.addPropertyWithValue('version', '2.0');
  root.addPropertyWithValue('calscale', 'GREGORIAN');
  root.addPropertyWithValue('method', method);

  const vevent = new ICAL.Component('vevent', root);
  vevent.addPropertyWithValue('uid', event.uid);
  vevent.addPropertyWithValue('dtstamp', ICAL.Time.fromJSDate(input.now ?? new Date(), true));
  vevent.addPropertyWithValue('sequence', event.sequence);
  if (event.recurrenceId) setTime(vevent, 'recurrence-id', event.recurrenceId);
  setTime(vevent, 'dtstart', event.start);
  setTime(vevent, 'dtend', event.end);
  // SPEC-8/R-13: một lời mời cho cả chuỗi mang RRULE; thư cho một lần lặp dùng RECURRENCE-ID ở trên.
  if (event.rrule && !event.recurrenceId) vevent.addPropertyWithValue('rrule', ICAL.Recur.fromString(event.rrule.replace(/^RRULE:/, '')));
  vevent.addPropertyWithValue('summary', event.summary);
  if (event.description) vevent.addPropertyWithValue('description', event.description);
  if (event.location) vevent.addPropertyWithValue('location', event.location);
  if (event.meetUrl) {
    // SPEC-8/R-20: RFC 7986 CONFERENCE và X-GOOGLE-CONFERENCE cho nút Join.
    const conference = new ICAL.Property('conference', vevent);
    conference.setParameter('value', 'URI');
    conference.setParameter('feature', 'VIDEO');
    conference.setParameter('label', 'Google Meet');
    conference.setValue(event.meetUrl);
    vevent.addProperty(conference);
    vevent.addPropertyWithValue('x-google-conference', event.meetUrl);
  }
  // SPEC-8/R-29: thư mời, cập nhật mang link Drive của từng tệp.
  for (const file of event.attachments ?? []) {
    const attach = new ICAL.Property('attach', vevent);
    if (file.title) attach.setParameter('filename', file.title);
    if (file.mimeType) attach.setParameter('fmttype', file.mimeType);
    attach.setValue(file.url);
    vevent.addProperty(attach);
  }
  vevent.addPropertyWithValue('status', method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED');
  addPerson(vevent, 'organizer', input.organizer, {});

  if (input.method === 'REPLY') {
    addPerson(vevent, 'attendee', input.reply.attendee, { partstat: input.reply.partstat });
  } else {
    for (const guest of event.attendees) {
      const params: Record<string, string> = { role: 'REQ-PARTICIPANT', partstat: guest.partstat ?? 'NEEDS-ACTION', rsvp: 'TRUE' };
      if (guest.name) params.cn = guest.name;
      addPerson(vevent, 'attendee', guest.email, params);
    }
  }
  root.addSubcomponent(vevent);

  const subject = `${subjectPrefix(input)} ${event.summary}`;
  return {
    subject,
    text: plainText(input, subject),
    calendar: serialize(root),
    calendarContentType: `text/calendar; charset=UTF-8; method=${method}`,
  };
}
