import type { CalendarEvent } from '../../google/calendar.client';
import type { InvitationEvent } from '../ical/ical-reader';
import { wallTimeToInstant } from '../ical/time-zones';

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
