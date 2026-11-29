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

export type SendOutcome = 'sent' | 'partial' | 'no_guests' | 'already_cancelled';
export type Scope = 'this' | 'all';
export type RsvpResponse = 'accepted' | 'tentative' | 'declined';

// Lỗi lịch theo hình dạng chung (PLAN-9 Notes): câu riêng ở `details.message`. Lỗi không có câu riêng (500, 401, ...) đi qua bộ lọc lỗi chung,
// chỉ có câu chung kèm mã tham chiếu ở `message` gốc (DSN-1/RZ-93): dùng câu đó khi thiếu `details.message`.
export class CalendarActionError extends Error {
  constructor(
    readonly status: number,
    readonly text: string | undefined,
  ) {
    super(`Calendar API trả ${status}`);
    this.name = 'CalendarActionError';
  }
}

async function send<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await apiFetch(path, {
    method,
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const payload = (await response.json().catch(() => null)) as { message?: string; details?: { message?: string } } | null;
  if (!response.ok) throw new CalendarActionError(response.status, payload?.details?.message ?? payload?.message);
  return payload as T;
}

const eventPath = (id: string) => `/api/calendar/events/${encodeURIComponent(id)}`;

export interface EventUpdate {
  title: string;
  start: string;
  end: string;
  guests: string[];
  location: string;
  description: string;
  // SPEC-8/R-29: chỉ gửi với scope=all, thay toàn bộ danh sách.
  // DSN-2/API-04 0.7.0: {fileId}, hay {url} để giữ tệp cũ không có fileId.
  attachments?: ({ fileId: string } | { url: string })[];
}

// DSN-2/API-04.
export const updateEvent = (id: string, scope: Scope, body: EventUpdate) =>
  send<{ event: CalendarEventSummary; outcome: SendOutcome; shareFailed?: string[] }>(`${eventPath(id)}?${new URLSearchParams({ scope })}`, 'PATCH', body);

// DSN-2/API-12, SPEC-8/R-29: cấp lại quyền xem tệp cho khách hiện tại; `failed` là địa chỉ vẫn lỗi.
export const shareEventFiles = (id: string) => send<{ failed: string[] }>(`${eventPath(id)}/share-files`, 'POST');

// DSN-2/API-05.
export const cancelEvent = (id: string, scope: Scope) => send<{ outcome: SendOutcome }>(`${eventPath(id)}?${new URLSearchParams({ scope })}`, 'DELETE');

// DSN-2/API-06.
export const rsvpEvent = (id: string, response: RsvpResponse) =>
  send<{ myResponse: RsvpResponse; outcome: SendOutcome }>(`${eventPath(id)}/rsvp`, 'POST', { response });

// DSN-2/API-07.
export const resendEvent = (id: string) => send<{ outcome: SendOutcome }>(`${eventPath(id)}/resend`, 'POST');

export interface MeetInfo {
  code: string;
  joinUrl: string;
  dialIn: string[];
  pin: string | null;
  source: 'conference' | 'text';
}

// DSN-2/API-08: thêm trả link đã đọc lại; gỡ trả {meet: null}. 429, 502 mang câu ở details.message.
export const addMeet = (id: string) => send<{ meet: MeetInfo }>(`${eventPath(id)}/meet`, 'PUT');
export const removeMeet = (id: string) => send<{ meet: null }>(`${eventPath(id)}/meet`, 'DELETE');
