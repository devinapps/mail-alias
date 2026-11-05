import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { GoogleAccessRequest } from '../../src/google/google-auth.service';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { CALENDAR_SCOPE, CalendarApiError, CalendarClient } from '../../src/google/calendar.client';
import { testAddress } from '../support/accounts';
import { FakeCalendar } from '../support/fake-calendar';

// PLAN-9/TK-01, DSN-2/CMP-06, DSN-2/IC-01: client Calendar qua mạo danh hub, chạy qua HTTP thật tới máy chủ Calendar giả.
const HUB = testAddress('hub-cal');
const HUB_REF = { flow: GOOGLE_FLOW.hub, mailbox: HUB } as const;
const TZ = 'Asia/Ho_Chi_Minh';
const WRITES = new Set(['calendars.insert', 'calendars.patch', 'events.insert', 'events.import', 'events.patch', 'events.delete']);

class RecordingTokens {
  readonly requests: GoogleAccessRequest[] = [];
  async getAccessToken(request: GoogleAccessRequest): Promise<string> {
    this.requests.push(request);
    return `token-${this.requests.length}`;
  }
}

const slot = (timeZone: string) => ({
  start: { dateTime: '2026-11-10T09:00:00+07:00', timeZone },
  end: { dateTime: '2026-11-10T10:00:00+07:00', timeZone },
});

describe('client Calendar (PLAN-9/TK-01)', () => {
  const fake = new FakeCalendar();
  let tokens: RecordingTokens;
  let client: CalendarClient;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    tokens = new RecordingTokens();
    client = new CalendarClient(tokens, { baseUrl: fake.baseUrl });
  });

  it('DSN-2/IC-01: mọi lệnh ghi mang sendUpdates=none (nơi Google nhận), conferenceDataVersion=1 và timeZone rõ của công ty', async () => {
    const calendar = await client.insertCalendar(HUB_REF, { summary: 'alias' }, { timeZone: TZ });
    await client.patchCalendar(HUB_REF, calendar.id, {}, { timeZone: TZ });
    // Người gọi đưa timeZone khác hoặc không đưa: client vẫn đặt timeZone công ty.
    const event = await client.insertEvent(HUB_REF, calendar.id, { summary: 'S', ...slot('UTC') }, { timeZone: TZ });
    await client.patchEvent(HUB_REF, calendar.id, event.id, { start: { dateTime: '2026-11-10T11:00:00+07:00' }, end: { dateTime: '2026-11-10T12:00:00+07:00' } }, { timeZone: TZ });
    await client.importEvent(HUB_REF, calendar.id, { iCalUID: 'uid-1', ...slot('UTC') }, { timeZone: TZ });
    await client.deleteEvent(HUB_REF, calendar.id, event.id);

    const writes = fake.calls.filter((call) => WRITES.has(call.operation));
    expect(writes.map((call) => call.operation)).toEqual(['calendars.insert', 'calendars.patch', 'events.insert', 'events.patch', 'events.import', 'events.delete']);
    expect(writes.every((call) => call.status >= 200 && call.status < 300)).toBe(true);
    for (const call of writes) {
      const body = call.body as { timeZone?: string; start?: { timeZone?: string }; end?: { timeZone?: string } } | undefined;
      if (call.operation.startsWith('calendars.')) expect(body?.timeZone, call.operation).toBe(TZ);
      if (['events.insert', 'events.patch', 'events.delete'].includes(call.operation)) expect(call.query.sendUpdates, call.operation).toBe('none');
      if (['events.insert', 'events.patch', 'events.import'].includes(call.operation)) {
        expect(call.query.conferenceDataVersion, call.operation).toBe('1');
        expect([body?.start?.timeZone, body?.end?.timeZone], call.operation).toEqual([TZ, TZ]);
      }
    }
  });

  it('mỗi lời gọi xin token scope calendar cho đúng hub, gửi Bearer', async () => {
    const calendar = await client.insertCalendar(HUB_REF, { summary: 'alias' }, { timeZone: TZ });
    await client.getCalendar(HUB_REF, calendar.id);
    expect(tokens.requests).toEqual([
      { flow: GOOGLE_FLOW.hub, mailbox: HUB, scope: CALENDAR_SCOPE },
      { flow: GOOGLE_FLOW.hub, mailbox: HUB, scope: CALENDAR_SCOPE },
    ]);
    expect(CALENDAR_SCOPE).toBe('https://www.googleapis.com/auth/calendar');
    expect(fake.calls.map((call) => call.authorization)).toEqual(['Bearer token-1', 'Bearer token-2']);
  });

  it('listEvents mặc định singleEvents=true; getEvent đọc lại conferenceData', async () => {
    const calendar = await client.insertCalendar(HUB_REF, { summary: 'alias' }, { timeZone: TZ });
    const series = await client.insertEvent(
      HUB_REF,
      calendar.id,
      { summary: 'R', recurrence: ['RRULE:FREQ=WEEKLY;COUNT=2'], ...slot(TZ), conferenceData: { createRequest: { requestId: 'req-1', conferenceSolutionKey: { type: 'hangoutsMeet' } } } },
      { timeZone: TZ },
    );
    const page = await client.listEvents(HUB_REF, calendar.id, { timeZone: TZ });
    expect(fake.calls.at(-1)?.query).toMatchObject({ singleEvents: 'true', timeZone: TZ });
    expect(page.items.map((item) => item.recurringEventId)).toEqual([series.id, series.id]);
    const read = await client.getEvent(HUB_REF, calendar.id, series.id);
    expect(read.conferenceData?.entryPoints?.[0]?.uri).toMatch(/^https:\/\/meet\.google\.com\//);
  });

  it('lỗi Google thành CalendarApiError(status, reason, retryAfter); không mang thân phản hồi', async () => {
    const calendar = await client.insertCalendar(HUB_REF, { summary: 'alias' }, { timeZone: TZ });
    fake.failNext('events.insert', { status: 403, reason: 'rateLimitExceeded', message: 'chi tiết bí mật', retryAfterSeconds: 30 });
    const error = await client.insertEvent(HUB_REF, calendar.id, slot(TZ), { timeZone: TZ }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CalendarApiError);
    expect(error).toMatchObject({ status: 403, reason: 'rateLimitExceeded', retryAfterSeconds: 30 });
    expect(String((error as Error).message)).not.toContain('bí mật');
    await expect(client.getEvent(HUB_REF, calendar.id, 'khong-co')).rejects.toMatchObject({ status: 404, reason: 'notFound' });
    const event = await client.insertEvent(HUB_REF, calendar.id, slot(TZ), { timeZone: TZ });
    await client.deleteEvent(HUB_REF, calendar.id, event.id);
    await expect(client.deleteEvent(HUB_REF, calendar.id, event.id)).rejects.toMatchObject({ status: 410, reason: 'deleted' });
  });
});
