import ICAL from 'ical.js';
import type { CalendarEvent } from '../../google/calendar.client';
import type { GmailPayload } from '../../google/gmail-mail.types';
import type { AttachmentLoader, InvitationEvent } from '../ical/ical-reader';
import { wallTimeToInstant } from '../ical/time-zones';

const CALENDAR_TYPES = new Set(['text/calendar', 'application/ics']);
const RECURRENCE_PROPS = ['rrule', 'exdate', 'rdate'];

// SPEC-8/R-13: dòng recurrence (RRULE, EXDATE, RDATE) của VEVENT gốc theo UID, để import chuỗi đủ mọi lần (DSN-2/DM-10).
export async function seriesRecurrence(part: GmailPayload, load: AttachmentLoader): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const visit = async (node: GmailPayload): Promise<void> => {
    const isCalendar = CALENDAR_TYPES.has((node.mimeType ?? '').toLowerCase()) || (node.filename ?? '').toLowerCase().endsWith('.ics');
    const data = isCalendar ? (node.body?.data ?? (node.body?.attachmentId ? await load(node.body.attachmentId) : undefined)) : undefined;
    if (data !== undefined) {
      const root = new ICAL.Component(ICAL.parse(Buffer.from(data, 'base64url').toString('utf8')));
      for (const vevent of root.getAllSubcomponents('vevent')) {
        if (vevent.getFirstProperty('recurrence-id')) continue;
        const uid = String(vevent.getFirstPropertyValue('uid'));
        const lines = RECURRENCE_PROPS.flatMap((name) => vevent.getAllProperties(name).map((prop) => prop.toICALString()));
        if (lines.length > 0 && !out.has(uid)) out.set(uid, lines);
      }
    }
    for (const child of node.parts ?? []) await visit(child);
  };
  await visit(part);
  return out;
}

// SPEC-8/R-13: lần lặp khớp RECURRENCE-ID theo ngày bắt đầu gốc (SRC-1#L417). RECURRENCE-ID có giờ đọc theo múi giờ của DTSTART thư.
export function matchingOccurrence(instances: CalendarEvent[], event: InvitationEvent): CalendarEvent | undefined {
  const key = event.recurrenceId!;
  if (event.start.allDay || !key.includes('T')) {
    return instances.find((instance) => (instance.originalStartTime?.date ?? instance.originalStartTime?.dateTime?.slice(0, 10)) === key.slice(0, 10));
  }
  const instant = wallTimeToInstant(key, event.start.timeZone).getTime();
  return instances.find((instance) => {
    const original = instance.originalStartTime?.dateTime;
    return original !== undefined && Date.parse(original) === instant;
  });
}
