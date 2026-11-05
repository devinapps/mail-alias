import { apiFetch } from '../api/client';

// Client API lịch (DSN-2/API-01). Lỗi HTTP thành CalendarApiError mang mã trạng thái.
export class CalendarApiError extends Error {
  constructor(readonly status: number) {
    super(`Calendar API trả ${status}`);
    this.name = 'CalendarApiError';
  }
}

export interface CalendarEventSummary {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  hasMeet: boolean;
  fromSpam: boolean;
  isOrganizer: boolean;
}

export interface CalendarEvents {
  timeZone: string;
  events: CalendarEventSummary[];
}

// DSN-2/API-01: from, to là ngày (YYYY-MM-DD) theo múi giờ công ty, `to` tính cả ngày đó.
export async function fetchEvents(from: string, to: string): Promise<CalendarEvents> {
  const response = await apiFetch(`/api/calendar/events?${new URLSearchParams({ from, to })}`);
  if (!response.ok) throw new CalendarApiError(response.status);
  const body = (await response.json()) as Partial<CalendarEvents> | null;
  if (typeof body?.timeZone !== 'string' || !Array.isArray(body.events)) throw new Error('Phản hồi lịch sai hình dạng');
  return { timeZone: body.timeZone, events: body.events };
}
