import { Inject, Injectable, Optional } from '@nestjs/common';
import { GoogleAuthService } from './google-auth.service';
import type { GoogleFlow } from './google-flow';
import type { GoogleScope } from './scopes';

// DSN-2/IC-07: scope ghi Calendar, chỉ client này dùng. PLAN-9/TK-03 thêm nó vào GOOGLE_SCOPES (scopes.ts); tới lúc đó TokenProvider
// từ chối scope này (invalid_scope) ngoài test, nên client chưa dùng được với Google thật.
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar' as GoogleScope;

export const CALENDAR_CLIENT_OPTIONS = Symbol('CALENDAR_CLIENT_OPTIONS');
export const DEFAULT_CALENDAR_BASE_URL = 'https://www.googleapis.com';
export const DEFAULT_CALENDAR_TIMEOUT_MS = 30_000;

const SAFE_REASON = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export interface CalendarRef {
  flow: GoogleFlow;
  mailbox: string;
}

export interface CalendarClientOptions {
  // Ghi đè được chỉ để test với máy chủ Calendar giả cục bộ.
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

// Lệnh ghi bắt buộc nêu timeZone (DSN-2/IC-01, DSN-2/RZ-14: timeZone công ty).
export interface CalendarWriteOptions {
  timeZone: string;
}

export interface CalendarResource {
  id: string;
  summary?: string;
  timeZone?: string;
}

export interface CalendarEventTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

export interface CalendarAttendee {
  email: string;
  responseStatus?: 'needsAction' | 'declined' | 'tentative' | 'accepted';
  organizer?: boolean;
  self?: boolean;
  displayName?: string;
}

export interface CalendarConferenceData {
  createRequest?: { requestId: string; conferenceSolutionKey?: { type: string }; status?: { statusCode: string } };
  conferenceId?: string;
  entryPoints?: { entryPointType: string; uri: string; label?: string }[];
}

export interface CalendarAttachment {
  fileUrl: string;
  // DSN-2/RZ-29: id tệp Drive (Google trả lại khi đọc).
  fileId?: string;
  title?: string;
  mimeType?: string;
  iconLink?: string;
}

export interface CalendarEvent {
  id: string;
  iCalUID?: string;
  status?: 'confirmed' | 'tentative' | 'cancelled';
  summary?: string;
  description?: string;
  location?: string;
  start?: CalendarEventTime;
  end?: CalendarEventTime;
  originalStartTime?: CalendarEventTime;
  recurrence?: string[];
  recurringEventId?: string;
  organizer?: { email: string; displayName?: string; self?: boolean };
  attendees?: CalendarAttendee[];
  conferenceData?: CalendarConferenceData;
  hangoutLink?: string;
  // SPEC-8/DF-15 (DSN-2/DM-16): chỉ đọc, ghi khi có supportsAttachments=true.
  attachments?: CalendarAttachment[];
  extendedProperties?: { private?: Record<string, string>; shared?: Record<string, string> };
  sequence?: number;
}

// Thân của insert, import, patch: mọi trường tùy chọn; conferenceData null để gỡ cuộc họp (DSN-2/RZ-20).
export type CalendarEventInput = Partial<Omit<CalendarEvent, 'conferenceData'>> & { conferenceData?: CalendarConferenceData | null };

export interface CalendarListOptions {
  timeMin?: string;
  timeMax?: string;
  iCalUID?: string;
  pageToken?: string;
  maxResults?: number;
  privateExtendedProperty?: string;
  timeZone?: string;
  // Mặc định true (DSN-2/RZ-13).
  singleEvents?: boolean;
  // SPEC-8/R-25: thẻ lời mời cần biết sự kiện đã bị hủy.
  showDeleted?: boolean;
}

export interface CalendarEventPage {
  items: CalendarEvent[];
  nextPageToken?: string;
}

// Lỗi của một lời gọi Calendar, chỉ mang trường đã kiểm (cùng quy ước với GmailApiError): `status` HTTP (0 khi không có phản hồi),
// `reason` định danh ngắn (notFound, deleted, rateLimitExceeded, ... hoặc network_error, timeout, invalid_response), `retryAfterSeconds`.
// Không có message hay thân phản hồi của Google. Người gọi tự quyết theo (status, reason), vd. 403/429 rateLimitExceeded (DSN-2/RZ-20).
export class CalendarApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Calendar request failed (${status} ${reason})`);
    this.name = 'CalendarApiError';
  }
}

type Query = Record<string, string | number | boolean | undefined>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function reasonOf(body: unknown, status: number): string {
  const error = isRecord(body) ? body.error : undefined;
  if (isRecord(error)) {
    const first = Array.isArray(error.errors) ? (error.errors[0] as unknown) : undefined;
    for (const candidate of [isRecord(first) ? first.reason : undefined, error.status]) {
      if (typeof candidate === 'string' && SAFE_REASON.test(candidate)) return candidate;
    }
  }
  return `http_${status}`;
}

function retryAfterOf(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  return value === null || !/^\d+$/.test(value.trim()) ? undefined : Number(value.trim());
}

// DSN-2/IC-01, DSN-2/RZ-14: mọi mốc thời gian trong thân ghi mang timeZone công ty, ghi đè giá trị người gọi đưa.
function withTimeZone(event: CalendarEventInput, timeZone: string): CalendarEventInput {
  const stamped: CalendarEventInput = { ...event };
  for (const key of ['start', 'end', 'originalStartTime'] as const) {
    const time = event[key];
    if (time) stamped[key] = { ...time, timeZone };
  }
  return stamped;
}

// DSN-2/CMP-06: client Calendar qua mạo danh hub. Mỗi lời gọi xin token theo scope từ GoogleAuthService (cổng mạo danh chạy mỗi lần).
// client không giữ token. Lệnh ghi sự kiện luôn `sendUpdates=none` (nơi Google nhận tham số này: insert, patch, delete; import và
// calendars.* không có), luôn `conferenceDataVersion=1` (insert, import, patch) và timeZone rõ (DSN-2/IC-01).
@Injectable()
export class CalendarClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly doFetch: typeof fetch;

  constructor(
    @Inject(GoogleAuthService) private readonly auth: Pick<GoogleAuthService, 'getAccessToken'>,
    @Optional() @Inject(CALENDAR_CLIENT_OPTIONS) options: CalendarClientOptions = {},
  ) {
    this.baseUrl = options.baseUrl ?? DEFAULT_CALENDAR_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_CALENDAR_TIMEOUT_MS;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) throw new Error('CalendarClient: timeoutMs must be a positive number');
    this.doFetch = options.fetch ?? fetch;
  }

  insertCalendar(ref: CalendarRef, calendar: { summary: string }, options: CalendarWriteOptions): Promise<CalendarResource> {
    return this.json(ref, 'POST', 'calendars', {}, { ...calendar, timeZone: options.timeZone });
  }

  getCalendar(ref: CalendarRef, calendarId: string): Promise<CalendarResource> {
    return this.json(ref, 'GET', this.calendarPath(calendarId));
  }

  patchCalendar(ref: CalendarRef, calendarId: string, patch: { summary?: string }, options: CalendarWriteOptions): Promise<CalendarResource> {
    return this.json(ref, 'PATCH', this.calendarPath(calendarId), {}, { ...patch, timeZone: options.timeZone });
  }

  insertEvent(ref: CalendarRef, calendarId: string, event: CalendarEventInput, options: CalendarWriteOptions): Promise<CalendarEvent> {
    return this.json(ref, 'POST', this.eventsPath(calendarId), { sendUpdates: 'none', conferenceDataVersion: 1, supportsAttachments: true }, withTimeZone(event, options.timeZone));
  }

  // DSN-2/RZ-08: nhận lời mời từ ngoài; Google không gửi thư cho import và không nhận sendUpdates ở đây.
  importEvent(ref: CalendarRef, calendarId: string, event: CalendarEventInput & { iCalUID: string }, options: CalendarWriteOptions): Promise<CalendarEvent> {
    return this.json(ref, 'POST', `${this.eventsPath(calendarId)}/import`, { conferenceDataVersion: 1, supportsAttachments: true }, withTimeZone(event, options.timeZone));
  }

  patchEvent(ref: CalendarRef, calendarId: string, eventId: string, patch: CalendarEventInput, options: CalendarWriteOptions): Promise<CalendarEvent> {
    return this.json(ref, 'PATCH', this.eventPath(calendarId, eventId), { sendUpdates: 'none', conferenceDataVersion: 1, supportsAttachments: true }, withTimeZone(patch, options.timeZone));
  }

  async deleteEvent(ref: CalendarRef, calendarId: string, eventId: string): Promise<void> {
    await this.http(ref, 'DELETE', this.eventPath(calendarId, eventId), { sendUpdates: 'none' });
  }

  getEvent(ref: CalendarRef, calendarId: string, eventId: string, options: { timeZone?: string } = {}): Promise<CalendarEvent> {
    return this.json(ref, 'GET', this.eventPath(calendarId, eventId), { timeZone: options.timeZone });
  }

  async listEvents(ref: CalendarRef, calendarId: string, options: CalendarListOptions = {}): Promise<CalendarEventPage> {
    const body = await this.json<{ items?: CalendarEvent[]; nextPageToken?: string }>(ref, 'GET', this.eventsPath(calendarId), {
      ...options,
      singleEvents: options.singleEvents ?? true,
    });
    return { items: body.items ?? [], ...(body.nextPageToken === undefined ? {} : { nextPageToken: body.nextPageToken }) };
  }

  private calendarPath(calendarId: string): string {
    return `calendars/${encodeURIComponent(calendarId)}`;
  }

  private eventsPath(calendarId: string): string {
    return `${this.calendarPath(calendarId)}/events`;
  }

  private eventPath(calendarId: string, eventId: string): string {
    return `${this.eventsPath(calendarId)}/${encodeURIComponent(eventId)}`;
  }

  private async json<T>(ref: CalendarRef, method: string, path: string, query: Query = {}, body?: unknown): Promise<T> {
    const text = await this.http(ref, method, path, query, body);
    const parsed = safeJson(text);
    if (!isRecord(parsed)) throw new CalendarApiError(200, 'invalid_response');
    return parsed as T;
  }

  // Token xin mới ở mỗi lời gọi và chỉ sống trong phạm vi hàm này.
  private async http(ref: CalendarRef, method: string, path: string, query: Query, body?: unknown): Promise<string> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined) params.append(key, String(value));
    const search = params.toString();
    const url = `${this.baseUrl}/calendar/v3/${path}${search === '' ? '' : `?${search}`}`;
    const token = await this.auth.getAccessToken({ flow: ref.flow, mailbox: ref.mailbox, scope: CALENDAR_SCOPE });
    let status: number;
    let headers: Headers;
    let text: string;
    try {
      const response = await this.doFetch(url, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      status = response.status;
      headers = response.headers;
      text = await response.text();
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      throw new CalendarApiError(0, name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error');
    }
    if (status < 200 || status >= 300) throw new CalendarApiError(status, reasonOf(safeJson(text), status), retryAfterOf(headers));
    return text;
  }
}
