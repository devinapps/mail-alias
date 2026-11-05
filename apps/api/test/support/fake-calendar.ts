import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

// PLAN-9/TK-01, DSN-2/CMP-06: máy chủ Google Calendar giả qua HTTP thật cho test của PLAN-9.
// Chỉ mô phỏng phần Calendar API v3 mà module Lịch dùng: calendars insert/get/patch, events insert/import/patch/delete/get/list.
// Chọn có chủ ý (ghi lại để TK sau không ngạc nhiên):
//  - tham số query không nằm trong danh sách của thao tác thì 400, như Google (vd. events.import không nhận sendUpdates).
//  - delete để lại sự kiện với status `cancelled`: get vẫn trả nó, list bỏ nó (trừ showDeleted=true), delete lần hai trả 410 `deleted`.
//  - import gặp iCalUID đã có trong lịch thì cập nhật sự kiện đó (giữ id).
//  - singleEvents=true trải RRULE FREQ=DAILY|WEEKLY|MONTHLY với COUNT, UNTIL, INTERVAL; id lần lặp là `<id gốc>_<YYYYMMDDTHHMMSSZ>`.
//    phép cộng ngày làm theo UTC (không theo giờ mùa hè). Patch hoặc delete một lần lặp lưu một bản ngoại lệ cho riêng lần đó.
//  - conferenceData.createRequest chỉ có tác dụng khi conferenceDataVersion=1; `meetPendingReads` là số lần get/list còn thấy `pending`
//    trước khi có link (Infinity: không bao giờ có); cùng requestId trả cùng cuộc họp; patch conferenceData null gỡ cuộc họp.
//  - thiếu Authorization thì 401; không phân biệt hub theo token.

export type FakeCalendarOperation =
  | 'calendars.insert'
  | 'calendars.get'
  | 'calendars.patch'
  | 'events.insert'
  | 'events.import'
  | 'events.patch'
  | 'events.delete'
  | 'events.get'
  | 'events.list'
  | 'unknown';

export interface FakeCalendarCall {
  operation: FakeCalendarOperation;
  method: string;
  path: string;
  query: Record<string, string>;
  // Thân JSON đã parse (undefined khi không có thân).
  body: unknown;
  authorization: string | undefined;
  status: number;
}

export interface CalendarFailureStep {
  status: number;
  reason?: string;
  message?: string;
  retryAfterSeconds?: number;
}

export interface FakeCalendarEntry {
  id: string;
  summary: string;
  timeZone: string;
  events: Map<string, StoredEvent>;
}

type Json = Record<string, unknown>;

interface StoredEvent {
  // Trường của sự kiện như Google trả, trừ conferenceData (dựng lúc trả từ `conference`).
  resource: Json;
  conference?: { requestId: string };
}

interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

const ALLOWED_PARAMS: Record<FakeCalendarOperation, readonly string[]> = {
  'calendars.insert': [],
  'calendars.get': [],
  'calendars.patch': [],
  'events.insert': ['sendUpdates', 'sendNotifications', 'conferenceDataVersion', 'maxAttendees', 'supportsAttachments'],
  'events.import': ['conferenceDataVersion', 'supportsAttachments'],
  'events.patch': ['sendUpdates', 'sendNotifications', 'conferenceDataVersion', 'maxAttendees', 'supportsAttachments', 'alwaysIncludeEmail'],
  'events.delete': ['sendUpdates', 'sendNotifications'],
  'events.get': ['timeZone', 'maxAttendees', 'alwaysIncludeEmail'],
  'events.list': [
    'iCalUID',
    'maxResults',
    'orderBy',
    'pageToken',
    'showDeleted',
    'singleEvents',
    'timeMin',
    'timeMax',
    'timeZone',
    'q',
    'updatedMin',
    'privateExtendedProperty',
    'sharedExtendedProperty',
    'maxAttendees',
    'alwaysIncludeEmail',
  ],
  unknown: [],
};

const ERROR_DEFAULTS: Record<number, { reason: string; message: string }> = {
  400: { reason: 'invalid', message: 'Bad Request' },
  401: { reason: 'authError', message: 'Invalid Credentials' },
  403: { reason: 'forbidden', message: 'Forbidden' },
  404: { reason: 'notFound', message: 'Not Found' },
  409: { reason: 'duplicate', message: 'The requested identifier already exists.' },
  410: { reason: 'deleted', message: 'Resource has been deleted' },
  429: { reason: 'rateLimitExceeded', message: 'Rate Limit Exceeded' },
  500: { reason: 'backendError', message: 'Backend Error' },
};

function errorReply(status: number, overrides: Omit<CalendarFailureStep, 'status'> = {}): Reply {
  const defaults = ERROR_DEFAULTS[status] ?? ERROR_DEFAULTS[status >= 500 ? 500 : 400]!;
  const message = overrides.message ?? defaults.message;
  const reason = overrides.reason ?? defaults.reason;
  return {
    status,
    body: { error: { code: status, message, errors: [{ domain: 'global', reason, message }] } },
    headers: overrides.retryAfterSeconds === undefined ? undefined : { 'retry-after': String(overrides.retryAfterSeconds) },
  };
}

const isRecord = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------- thời gian và RRULE

function startMs(time: unknown): number {
  if (!isRecord(time)) return Number.NaN;
  if (typeof time.dateTime === 'string') return Date.parse(time.dateTime);
  if (typeof time.date === 'string') return Date.parse(`${time.date}T00:00:00Z`);
  return Number.NaN;
}

const compactUtc = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const isoUtc = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}/, '');

function parseUntil(value: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(value);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 23), Number(m[5] ?? 59), Number(m[6] ?? 59));
}

// Mốc bắt đầu (ms, UTC) của từng lần lặp; null khi không có RRULE hiểu được.
function occurrences(resource: Json): number[] | null {
  const rule = Array.isArray(resource.recurrence)
    ? (resource.recurrence as unknown[]).find((line): line is string => typeof line === 'string' && line.startsWith('RRULE:'))
    : undefined;
  const first = startMs(resource.start);
  if (rule === undefined || Number.isNaN(first)) return null;
  const parts = Object.fromEntries(rule.slice(6).split(';').map((part) => part.split('=') as [string, string]));
  const interval = Number(parts.INTERVAL ?? 1);
  const count = parts.COUNT === undefined ? undefined : Number(parts.COUNT);
  const until = parts.UNTIL === undefined ? undefined : parseUntil(parts.UNTIL);
  const result: number[] = [];
  for (let index = 0; result.length < (count ?? 730) && index < 730; index += 1) {
    const date = new Date(first);
    if (parts.FREQ === 'DAILY') date.setUTCDate(date.getUTCDate() + index * interval);
    else if (parts.FREQ === 'WEEKLY') date.setUTCDate(date.getUTCDate() + index * interval * 7);
    else if (parts.FREQ === 'MONTHLY') date.setUTCMonth(date.getUTCMonth() + index * interval);
    else return null;
    if (until !== undefined && date.getTime() > until) break;
    result.push(date.getTime());
  }
  return result;
}

// ---------------------------------------------------------------- máy chủ

const ROUTE = /^calendar\/v3\/calendars(?:\/([^/]+)(?:\/events(?:\/([^/]+))?)?)?$/;

export class FakeCalendar {
  readonly calls: FakeCalendarCall[] = [];
  // Số lần get/list còn thấy cuộc họp ở trạng thái pending (mỗi cuộc họp đếm riêng, tính từ lúc tạo).
  meetPendingReads = 0;
  private readonly calendars = new Map<string, FakeCalendarEntry>();
  private readonly meetings = new Map<string, { code: string; readsLeft: number }>();
  private failures: { operation: FakeCalendarOperation | '*'; steps: CalendarFailureStep[] }[] = [];
  private server!: Server;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => this.handle(req, res, Buffer.concat(chunks).toString('utf8')));
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  reset(): void {
    this.calendars.clear();
    this.meetings.clear();
    this.calls.length = 0;
    this.failures = [];
    this.meetPendingReads = 0;
  }

  calendar(id: string): FakeCalendarEntry | undefined {
    return this.calendars.get(id);
  }

  callCount(operation?: FakeCalendarOperation): number {
    return operation === undefined ? this.calls.length : this.calls.filter((call) => call.operation === operation).length;
  }

  // Các lời gọi kế tiếp của `operation` (hoặc mọi thao tác với '*') nhận lần lượt các lỗi này, hết chuỗi thì trả bình thường.
  failNext(operation: FakeCalendarOperation | '*', ...steps: CalendarFailureStep[]): void {
    this.failures.push({ operation, steps: [...steps] });
  }

  private handle(req: IncomingMessage, res: ServerResponse, text: string): void {
    const url = new URL(req.url ?? '/', 'http://fake.invalid');
    const method = req.method ?? 'GET';
    const match = ROUTE.exec(url.pathname.replace(/^\//, ''));
    const operation = classify(method, match);
    let body: unknown;
    try {
      body = text === '' ? undefined : (JSON.parse(text) as unknown);
    } catch {
      body = text;
    }
    const call: FakeCalendarCall = {
      operation,
      method,
      path: `${url.pathname}${url.search}`,
      query: Object.fromEntries(url.searchParams),
      body,
      authorization: req.headers.authorization,
      status: 0,
    };
    this.calls.push(call);

    const failure = this.failures.find((f) => f.steps.length > 0 && (f.operation === operation || f.operation === '*'))?.steps.shift();
    const reply = failure ? errorReply(failure.status, failure) : this.dispatch(operation, match, url.searchParams, body, call.authorization);
    call.status = reply.status;
    if (reply.body === undefined) {
      res.writeHead(reply.status, reply.headers);
      res.end();
      return;
    }
    res.writeHead(reply.status, { 'content-type': 'application/json; charset=UTF-8', ...reply.headers });
    res.end(JSON.stringify(reply.body));
  }

  private dispatch(
    operation: FakeCalendarOperation,
    match: RegExpExecArray | null,
    params: URLSearchParams,
    body: unknown,
    authorization: string | undefined,
  ): Reply {
    if (!authorization) return errorReply(401);
    if (operation === 'unknown' || !match) return errorReply(404);
    const unknownParam = [...params.keys()].find((key) => !ALLOWED_PARAMS[operation].includes(key));
    if (unknownParam !== undefined) return errorReply(400, { reason: 'badRequest', message: `Unknown parameter ${unknownParam}` });
    if (operation !== 'calendars.get' && operation !== 'events.get' && operation !== 'events.list' && operation !== 'events.delete') {
      if (!isRecord(body)) return errorReply(400, { reason: 'parseError' });
    }
    const input = (body ?? {}) as Json;

    if (operation === 'calendars.insert') {
      const entry: FakeCalendarEntry = {
        id: `${randomUUID().replaceAll('-', '')}@group.calendar.google.com`,
        summary: String(input.summary ?? ''),
        timeZone: String(input.timeZone ?? 'UTC'),
        events: new Map(),
      };
      this.calendars.set(entry.id, entry);
      return { status: 200, body: calendarResource(entry) };
    }
    const calendar = this.calendars.get(decodeURIComponent(match[1]!));
    if (!calendar) return errorReply(404);
    const conference = params.get('conferenceDataVersion') === '1';
    switch (operation) {
      case 'calendars.get':
        return { status: 200, body: calendarResource(calendar) };
      case 'calendars.patch':
        if (typeof input.summary === 'string') calendar.summary = input.summary;
        if (typeof input.timeZone === 'string') calendar.timeZone = input.timeZone;
        return { status: 200, body: calendarResource(calendar) };
      case 'events.insert': {
        const id = typeof input.id === 'string' ? input.id : randomUUID().replaceAll('-', '');
        if (calendar.events.has(id)) return errorReply(409);
        return { status: 200, body: this.render(this.store(calendar, id, input, conference), false) };
      }
      case 'events.import': {
        if (typeof input.iCalUID !== 'string') return errorReply(400, { reason: 'required', message: 'Missing iCalUID' });
        const existing = [...calendar.events.values()].find((e) => e.resource.iCalUID === input.iCalUID && !e.resource.recurringEventId);
        const id = existing ? String(existing.resource.id) : randomUUID().replaceAll('-', '');
        const merged = existing ? { ...input, id } : input;
        if (existing) calendar.events.delete(id);
        return { status: 200, body: this.render(this.store(calendar, id, merged, conference), false) };
      }
      case 'events.list':
        return { status: 200, body: this.list(calendar, params) };
    }
    const eventId = decodeURIComponent(match[2]!);
    const event = calendar.events.get(eventId) ?? this.instance(calendar, eventId);
    if (!event) return errorReply(404);
    switch (operation) {
      case 'events.get':
        return { status: 200, body: this.render(event, true) };
      case 'events.patch': {
        const { conferenceData, ...rest } = input;
        event.resource = { ...event.resource, ...rest, id: event.resource.id };
        if (conferenceData === null) delete event.conference;
        else if (conference) this.attachConference(event, conferenceData);
        calendar.events.set(eventId, event);
        return { status: 200, body: this.render(event, false) };
      }
      case 'events.delete':
        if (event.resource.status === 'cancelled') return errorReply(410);
        event.resource.status = 'cancelled';
        calendar.events.set(eventId, event);
        return { status: 204 };
    }
    return errorReply(404);
  }

  private store(calendar: FakeCalendarEntry, id: string, input: Json, conference: boolean): StoredEvent {
    const { conferenceData, ...rest } = input;
    const event: StoredEvent = {
      resource: {
        organizer: { email: calendar.id, self: true },
        ...rest,
        id,
        iCalUID: typeof input.iCalUID === 'string' ? input.iCalUID : `${id}@google.com`,
        status: 'confirmed',
      },
    };
    if (conference) this.attachConference(event, conferenceData);
    calendar.events.set(id, event);
    return event;
  }

  private attachConference(event: StoredEvent, conferenceData: unknown): void {
    const request = isRecord(conferenceData) && isRecord(conferenceData.createRequest) ? conferenceData.createRequest : undefined;
    if (typeof request?.requestId !== 'string') return;
    if (!this.meetings.has(request.requestId)) {
      const code = randomUUID().replace(/[^a-z]/g, '').padEnd(10, 'x').slice(0, 10);
      this.meetings.set(request.requestId, { code: `${code.slice(0, 3)}-${code.slice(3, 7)}-${code.slice(7)}`, readsLeft: this.meetPendingReads });
    }
    event.conference = { requestId: request.requestId };
  }

  // `read`: lời gọi đọc (get, list) tiêu một lần pending của cuộc họp.
  private render(event: StoredEvent, read: boolean): Json {
    if (!event.conference) return { ...event.resource };
    const meeting = this.meetings.get(event.conference.requestId)!;
    const pending = meeting.readsLeft > 0;
    if (read && pending) meeting.readsLeft -= 1;
    const createRequest = {
      requestId: event.conference.requestId,
      conferenceSolutionKey: { type: 'hangoutsMeet' },
      status: { statusCode: pending ? 'pending' : 'success' },
    };
    if (pending) return { ...event.resource, conferenceData: { createRequest } };
    const uri = `https://meet.google.com/${meeting.code}`;
    return {
      ...event.resource,
      hangoutLink: uri,
      conferenceData: {
        createRequest,
        conferenceId: meeting.code,
        conferenceSolution: { key: { type: 'hangoutsMeet' }, name: 'Google Meet' },
        entryPoints: [{ entryPointType: 'video', uri, label: uri.replace('https://', '') }],
      },
    };
  }

  // Lần lặp sinh từ RRULE của sự kiện gốc, chưa có bản ngoại lệ.
  private instance(calendar: FakeCalendarEntry, instanceId: string): StoredEvent | undefined {
    const split = /^(.+)_(\d{8}T\d{6}Z)$/.exec(instanceId);
    const base = split ? calendar.events.get(split[1]!) : undefined;
    if (!base || !split) return undefined;
    return this.expand(base).find((item) => item.resource.id === instanceId);
  }

  private expand(base: StoredEvent): StoredEvent[] {
    const starts = occurrences(base.resource);
    if (starts === null) return [base];
    const duration = startMs(base.resource.end) - startMs(base.resource.start);
    const timeZone = isRecord(base.resource.start) ? base.resource.start.timeZone : undefined;
    const { recurrence: _recurrence, ...shared } = base.resource;
    return starts.map((ms) => ({
      ...(base.conference ? { conference: { ...base.conference } } : {}),
      resource: {
        ...shared,
        id: `${String(base.resource.id)}_${compactUtc(ms)}`,
        recurringEventId: base.resource.id,
        originalStartTime: { dateTime: isoUtc(ms), timeZone },
        start: { dateTime: isoUtc(ms), timeZone },
        end: { dateTime: isoUtc(ms + duration), timeZone },
      },
    }));
  }

  private list(calendar: FakeCalendarEntry, params: URLSearchParams): Json {
    const single = params.get('singleEvents') === 'true';
    const all = [...calendar.events.values()];
    let items: StoredEvent[] = [];
    for (const event of all) {
      if (event.resource.recurringEventId !== undefined) continue;
      if (!single) items.push(event);
      else if (event.resource.status === 'cancelled') continue;
      else items.push(...this.expand(event).map((item) => calendar.events.get(String(item.resource.id)) ?? item));
    }
    if (params.get('showDeleted') !== 'true') items = items.filter((item) => item.resource.status !== 'cancelled');
    const uid = params.get('iCalUID');
    if (uid !== null) items = items.filter((item) => item.resource.iCalUID === uid);
    const min = params.get('timeMin') === null ? undefined : Date.parse(params.get('timeMin')!);
    const max = params.get('timeMax') === null ? undefined : Date.parse(params.get('timeMax')!);
    items = items.filter((item) => {
      const start = startMs(item.resource.start);
      const end = startMs(item.resource.end);
      return (min === undefined || end > min) && (max === undefined || start < max);
    });
    items.sort((a, b) => startMs(a.resource.start) - startMs(b.resource.start));
    const offset = Number(params.get('pageToken') ?? 0);
    const size = Number(params.get('maxResults') ?? 250);
    const page = items.slice(offset, offset + size);
    return {
      kind: 'calendar#events',
      timeZone: calendar.timeZone,
      items: page.map((item) => this.render(item, true)),
      ...(offset + size < items.length ? { nextPageToken: String(offset + size) } : {}),
    };
  }
}

function classify(method: string, match: RegExpExecArray | null): FakeCalendarOperation {
  if (!match) return 'unknown';
  const [, calendarId, eventPart] = match;
  const isEventsRoute = match[0].includes('/events');
  if (calendarId === undefined) return method === 'POST' ? 'calendars.insert' : 'unknown';
  if (!isEventsRoute) return method === 'GET' ? 'calendars.get' : method === 'PATCH' ? 'calendars.patch' : 'unknown';
  if (eventPart === undefined) return method === 'GET' ? 'events.list' : method === 'POST' ? 'events.insert' : 'unknown';
  if (eventPart === 'import') return method === 'POST' ? 'events.import' : 'unknown';
  if (method === 'GET') return 'events.get';
  if (method === 'PATCH') return 'events.patch';
  if (method === 'DELETE') return 'events.delete';
  return 'unknown';
}

function calendarResource(entry: FakeCalendarEntry): Json {
  return { kind: 'calendar#calendar', id: entry.id, summary: entry.summary, timeZone: entry.timeZone };
}
