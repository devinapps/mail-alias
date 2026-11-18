import ICAL from 'ical.js';
import type { GmailPayload } from '../../google/gmail-mail.types';
import { resolveTimeZone, wallTimeToInstant } from './time-zones';

// SPEC-8/R-15: cả ngày giữ ngày (date kết thúc không tính); có giờ giữ giờ treo tường + múi giờ, kèm thời điểm UTC tương ứng.
export type EventTime = { allDay: true; date: string } | { allDay: false; dateTime: string; timeZone: string; instant: string };

export type InvitationMethod = 'REQUEST' | 'CANCEL' | 'REPLY';

export interface InvitationPerson {
  email: string;
  name: string | null;
}

export interface InvitationAttendee extends InvitationPerson {
  partstat: string;
}

export interface InvitationEvent {
  method: InvitationMethod;
  uid: string;
  recurrenceId: string | null;
  sequence: number;
  summary: string;
  description: string | null;
  location: string | null;
  organizer: InvitationPerson;
  attendees: InvitationAttendee[];
  start: EventTime;
  end: EventTime;
  // Các ngày sự kiện cả ngày chiếm (ngày kết thúc không tính); rỗng với sự kiện có giờ.
  days: string[];
  // SPEC-8/R-13: dòng RRULE, EXDATE, RDATE của VEVENT gốc (DSN-2/DM-10); rỗng với sự kiện đơn và lần lặp riêng.
  recurrence: string[];
  // SPEC-8/DF-15, DSN-2/RZ-27: ATTACH có URL https (FILENAME, FMTTYPE); ATTACH nhị phân hay scheme khác bị bỏ.
  attachments: InvitationAttachment[];
}

export interface InvitationAttachment {
  title: string;
  mimeType: string | null;
  fileUrl: string;
}

// Nạp nội dung một tệp đính kèm Gmail theo attachmentId, trả dữ liệu base64url.
export type AttachmentLoader = (attachmentId: string) => Promise<string>;

const CALENDAR_TYPES = new Set(['text/calendar', 'application/ics']);

const isCalendarPart = (part: GmailPayload): boolean =>
  CALENDAR_TYPES.has((part.mimeType ?? '').toLowerCase()) || (part.filename ?? '').toLowerCase().endsWith('.ics');

// SPEC-8/R-08: mọi phần lịch ở mọi độ sâu, cả phần inline lẫn tệp đính kèm, theo thứ tự trong thư.
async function collectCalendarTexts(part: GmailPayload, load: AttachmentLoader, out: string[]): Promise<void> {
  if (isCalendarPart(part)) {
    const data = part.body?.data ?? (part.body?.attachmentId ? await load(part.body.attachmentId) : undefined);
    if (data !== undefined) out.push(Buffer.from(data, 'base64url').toString('utf8'));
  }
  for (const child of part.parts ?? []) await collectCalendarTexts(child, load, out);
}

const mailto = (value: string): string => value.replace(/^mailto:/i, '').trim().toLowerCase();

function person(prop: ICAL.Property): InvitationPerson {
  const cn = prop.getParameter('cn');
  return { email: mailto(String(prop.getFirstValue())), name: typeof cn === 'string' ? cn : null };
}

const pad = (n: number): string => String(n).padStart(2, '0');
const dateOf = (t: ICAL.Time): string => `${t.year}-${pad(t.month)}-${pad(t.day)}`;

// SPEC-8/R-15: VALUE=DATE → cả ngày; hậu tố Z → UTC; TZID → IANA hay ánh xạ Windows; không biết hoặc floating → múi giờ công ty.
function eventTime(prop: ICAL.Property, companyTimeZone: string): EventTime {
  const time = prop.getFirstValue() as ICAL.Time;
  if (time.isDate) return { allDay: true, date: dateOf(time) };
  const wall = `${dateOf(time)}T${pad(time.hour)}:${pad(time.minute)}:${pad(time.second)}`;
  const tzid = prop.getParameter('tzid');
  const timeZone = time.zone === ICAL.Timezone.utcTimezone ? 'UTC' : resolveTimeZone(typeof tzid === 'string' ? tzid : undefined, companyTimeZone);
  return { allDay: false, dateTime: wall, timeZone, instant: wallTimeToInstant(wall, timeZone).toISOString() };
}

function allDayDays(start: EventTime, end: EventTime): string[] {
  if (!start.allDay || !end.allDay) return [];
  const days: string[] = [];
  // SPEC-8/R-15: DTEND của sự kiện cả ngày không tính.
  for (let d = new Date(`${start.date}T00:00:00Z`); d.toISOString().slice(0, 10) < end.date; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

function recurrenceKey(vevent: ICAL.Component): string | null {
  const prop = vevent.getFirstProperty('recurrence-id');
  if (!prop) return null;
  const t = prop.getFirstValue() as ICAL.Time;
  return t.isDate ? dateOf(t) : `${dateOf(t)}T${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}`;
}

const RECURRENCE_PROPS = ['rrule', 'exdate', 'rdate'];

function attachmentsOf(vevent: ICAL.Component): InvitationAttachment[] {
  return vevent.getAllProperties('attach').flatMap((prop) => {
    const value = prop.getFirstValue();
    if (typeof value !== 'string' || !value.startsWith('https://')) return [];
    const filename = prop.getParameter('filename');
    const fmttype = prop.getParameter('fmttype');
    return [{ title: typeof filename === 'string' && filename !== '' ? filename : value, mimeType: typeof fmttype === 'string' ? fmttype : null, fileUrl: value }];
  });
}

const recurrenceLines = (vevent: ICAL.Component): string[] =>
  vevent.getFirstProperty('recurrence-id') ? [] : RECURRENCE_PROPS.flatMap((name) => vevent.getAllProperties(name).map((prop) => prop.toICALString()));

function parseCalendar(text: string, companyTimeZone: string): InvitationEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  const method = String(root.getFirstPropertyValue('method') ?? 'REQUEST').toUpperCase() as InvitationMethod;
  return root.getAllSubcomponents('vevent').map((vevent) => {
    const startProp = vevent.getFirstProperty('dtstart');
    if (!startProp) throw new Error('VEVENT thiếu DTSTART');
    const start = eventTime(startProp, companyTimeZone);
    const endProp = vevent.getFirstProperty('dtend');
    const end = endProp ? eventTime(endProp, companyTimeZone) : start;
    const organizerProp = vevent.getFirstProperty('organizer');
    const text = (name: string): string | null => {
      const value = vevent.getFirstPropertyValue(name);
      return value === null || value === undefined ? null : String(value);
    };
    return {
      method,
      uid: String(vevent.getFirstPropertyValue('uid')),
      recurrenceId: recurrenceKey(vevent),
      sequence: Number(vevent.getFirstPropertyValue('sequence') ?? 0),
      summary: text('summary') ?? '',
      description: text('description'),
      location: text('location'),
      organizer: organizerProp ? person(organizerProp) : { email: '', name: null },
      attendees: vevent.getAllProperties('attendee').map((prop) => {
        const partstat = prop.getParameter('partstat');
        return { ...person(prop), partstat: typeof partstat === 'string' ? partstat.toUpperCase() : 'NEEDS-ACTION' };
      }),
      start,
      end,
      days: allDayDays(start, end),
      recurrence: recurrenceLines(vevent),
      attachments: attachmentsOf(vevent),
    };
  });
}

// SPEC-8/R-08: mỗi sự kiện (UID + RECURRENCE-ID) tính một lần mỗi thư, giữ bản xuất hiện đầu tiên.
export async function readInvitations(payload: GmailPayload, load: AttachmentLoader, companyTimeZone: string): Promise<InvitationEvent[]> {
  const texts: string[] = [];
  await collectCalendarTexts(payload, load, texts);
  const seen = new Map<string, InvitationEvent>();
  for (const text of texts) {
    for (const event of parseCalendar(text, companyTimeZone)) {
      const key = `${event.uid}\u0000${event.recurrenceId ?? ''}`;
      if (!seen.has(key)) seen.set(key, event);
    }
  }
  return [...seen.values()];
}
