import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeCalendar } from './fake-calendar';

// Hình JSON của phản hồi Calendar mà test này đọc.
interface EventJson {
  id: string;
  iCalUID: string;
  status: string;
  summary: string;
  recurringEventId: string;
  start: { dateTime: string; timeZone: string };
  conferenceData?: { createRequest?: { requestId: string; status: { statusCode: string } }; entryPoints?: { uri: string }[] };
  items: EventJson[];
  error: { code: number; errors: { reason: string }[] };
}

// PLAN-9/TK-01, DSN-2/CMP-06: máy chủ Calendar giả qua HTTP thật.
const TOKEN = 'token-hub-cal';
const TZ = 'Asia/Ho_Chi_Minh';

describe('máy chủ Calendar giả (PLAN-9/TK-01)', () => {
  const fake = new FakeCalendar();
  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => fake.reset());

  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fake.baseUrl}/calendar/v3/${path}`, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, json: (text === '' ? {} : JSON.parse(text)) as EventJson };
  };
  const newCalendar = async () => (await call('POST', 'calendars', { summary: 'a', timeZone: TZ })).json.id;
  const slot = (hour: number) => ({
    start: { dateTime: `2026-11-10T${String(hour).padStart(2, '0')}:00:00+07:00`, timeZone: TZ },
    end: { dateTime: `2026-11-10T${String(hour + 1).padStart(2, '0')}:00:00+07:00`, timeZone: TZ },
  });

  it('calendars insert, get, patch; thiếu Authorization thì 401', async () => {
    const id = await newCalendar();
    expect((await call('GET', `calendars/${encodeURIComponent(id)}`)).json).toMatchObject({ id, summary: 'a', timeZone: TZ });
    await call('PATCH', `calendars/${encodeURIComponent(id)}`, { timeZone: 'UTC' });
    expect(fake.calendar(id)?.timeZone).toBe('UTC');
    expect((await call('GET', 'calendars/khong-co')).status).toBe(404);
    expect((await fetch(`${fake.baseUrl}/calendar/v3/calendars`, { method: 'POST', body: '{}' })).status).toBe(401);
    expect(fake.callCount('calendars.insert')).toBe(2);
  });

  it('events insert, get, patch, delete; delete để lại status cancelled, list bỏ sự kiện cancelled, xóa lần hai trả 410', async () => {
    const cal = encodeURIComponent(await newCalendar());
    const created = (await call('POST', `calendars/${cal}/events?sendUpdates=none&conferenceDataVersion=1`, { summary: 'S', ...slot(9) })).json;
    await call('PATCH', `calendars/${cal}/events/${created.id}?sendUpdates=none&conferenceDataVersion=1`, { summary: 'S2' });
    expect((await call('GET', `calendars/${cal}/events/${created.id}`)).json.summary).toBe('S2');
    expect((await call('DELETE', `calendars/${cal}/events/${created.id}?sendUpdates=none`)).status).toBe(204);
    expect((await call('GET', `calendars/${cal}/events/${created.id}`)).json.status).toBe('cancelled');
    expect((await call('GET', `calendars/${cal}/events`)).json.items).toEqual([]);
    expect((await call('DELETE', `calendars/${cal}/events/${created.id}?sendUpdates=none`)).status).toBe(410);
  });

  it('tham số query lạ bị từ chối 400 như Google; lời gọi ghi lại query', async () => {
    const cal = encodeURIComponent(await newCalendar());
    const bad = await call('POST', `calendars/${cal}/events/import?sendUpdates=none`, { iCalUID: 'u1', ...slot(9) });
    expect(bad.status).toBe(400);
    await call('POST', `calendars/${cal}/events?sendUpdates=none`, slot(9));
    expect(fake.calls.at(-1)?.query).toEqual({ sendUpdates: 'none' });
  });

  it('import theo iCalUID: lần hai cập nhật cùng sự kiện', async () => {
    const cal = encodeURIComponent(await newCalendar());
    const first = (await call('POST', `calendars/${cal}/events/import`, { iCalUID: 'u1', summary: 'v1', ...slot(9) })).json;
    const second = (await call('POST', `calendars/${cal}/events/import`, { iCalUID: 'u1', summary: 'v2', ...slot(9) })).json;
    expect(second.id).toBe(first.id);
    expect((await call('GET', `calendars/${cal}/events?iCalUID=u1`)).json.items.map((e) => e.summary)).toEqual(['v2']);
  });

  it('list singleEvents=true trải RRULE COUNT thành từng lần lặp; patch một lần lặp chỉ đổi lần đó', async () => {
    const cal = encodeURIComponent(await newCalendar());
    const series = (await call('POST', `calendars/${cal}/events`, { summary: 'R', recurrence: ['RRULE:FREQ=DAILY;COUNT=3'], ...slot(9) })).json;
    const instances = (await call('GET', `calendars/${cal}/events?singleEvents=true`)).json.items;
    expect(instances).toHaveLength(3);
    expect(instances.every((i) => i.recurringEventId === series.id)).toBe(true);
    await call('PATCH', `calendars/${cal}/events/${instances[1]!.id}`, { summary: 'R-mot-lan' });
    const after = (await call('GET', `calendars/${cal}/events?singleEvents=true`)).json.items.map((i) => i.summary);
    expect(after).toEqual(['R', 'R-mot-lan', 'R']);
    expect((await call('GET', `calendars/${cal}/events`)).json.items).toHaveLength(1);
  });

  it('conferenceData: pending trong số lần đọc cấu hình được, cùng requestId trả cùng link, patch null gỡ', async () => {
    const cal = encodeURIComponent(await newCalendar());
    fake.meetPendingReads = 1;
    const body = { ...slot(9), conferenceData: { createRequest: { requestId: 'r1', conferenceSolutionKey: { type: 'hangoutsMeet' } } } };
    const created = (await call('POST', `calendars/${cal}/events?conferenceDataVersion=1`, body)).json;
    expect(created.conferenceData?.createRequest?.status.statusCode).toBe('pending');
    const first = (await call('GET', `calendars/${cal}/events/${created.id}`)).json;
    expect(first.conferenceData?.createRequest?.status.statusCode).toBe('pending');
    const read = (await call('GET', `calendars/${cal}/events/${created.id}`)).json;
    const uri = read.conferenceData?.entryPoints?.[0]?.uri;
    expect(uri).toMatch(/^https:\/\/meet\.google\.com\//);
    const again = (await call('POST', `calendars/${cal}/events?conferenceDataVersion=1`, body)).json;
    expect((await call('GET', `calendars/${cal}/events/${again.id}`)).json.conferenceData?.entryPoints?.[0]?.uri).toBe(uri);
    await call('PATCH', `calendars/${cal}/events/${created.id}?conferenceDataVersion=1`, { conferenceData: null });
    expect((await call('GET', `calendars/${cal}/events/${created.id}`)).json.conferenceData).toBeUndefined();
  });

  it('conferenceData không kèm conferenceDataVersion=1 bị bỏ qua', async () => {
    const cal = encodeURIComponent(await newCalendar());
    const body = { ...slot(9), conferenceData: { createRequest: { requestId: 'r2' } } };
    expect((await call('POST', `calendars/${cal}/events`, body)).json.conferenceData).toBeUndefined();
  });

  it('lỗi rateLimitExceeded cấu hình được cho thao tác kế tiếp', async () => {
    const cal = encodeURIComponent(await newCalendar());
    fake.failNext('events.insert', { status: 403, reason: 'rateLimitExceeded' });
    const failed = await call('POST', `calendars/${cal}/events`, slot(9));
    expect(failed.status).toBe(403);
    expect(failed.json.error.errors[0]?.reason).toBe('rateLimitExceeded');
    expect((await call('POST', `calendars/${cal}/events`, slot(9))).status).toBe(200);
    expect(fake.callCount('events.insert')).toBe(2);
  });
});
