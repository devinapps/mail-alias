import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { CalendarReadService } from '../../src/calendar/calendar-read.service';
import { AppError } from '../../src/common/errors/error-codes';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { CalendarClient } from '../../src/google/calendar.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { discoverRoutes } from '../support/routes';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-04, DSN-2/API-01, API-02, RZ-02, RZ-14, RZ-22: đọc lịch alias qua HTTP thật, PostgreSQL thật và máy chủ Calendar giả.
const PASSWORD = 'Aa1!aaaa';
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const fixture = (name: string) => JSON.parse(readFileSync(join(__dirname, '../../../../fixtures', name), 'utf8')) as { query?: Record<string, string>; params?: Record<string, string>; status?: number; body?: Record<string, unknown> };
const eventsRequest = fixture('calendar-events.request.json');
const eventsResponse = fixture('calendar-events.response.json');
const emptyResponse = fixture('calendar-events.empty.response.json');
const detailRequest = fixture('calendar-event-detail.request.json');
const detailResponse = fixture('calendar-event-detail.response.json');

// Hình dạng kiểu của một giá trị JSON (trường và kiểu, đệ quy) để so response với fixture.
const shape = (value: unknown): unknown => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.map(shape);
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value as object).map(([key, item]) => [key, shape(item)]).sort(([a], [b]) => String(a).localeCompare(String(b))));
  return typeof value;
};

interface Alias {
  id: string;
  address: string;
  cookie: string;
}

describe('đọc lịch alias: GET /api/calendar/events và /events/:id (PLAN-9/TK-04)', () => {
  const fake = new FakeCalendar();
  let harness: Harness;
  let pool: Pool;
  let read: CalendarReadService;
  let client: CalendarClient;
  let calendars: AliasCalendarService;
  let hubAddress: string;
  let a: Alias;
  let b: Alias;
  let admin: string;
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    // Harness chỉ chạy 0001 tới 0005 và 0009; bảng lịch (0041) thêm trực tiếp.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0041_calendar.sql'), 'utf8'));
    read = harness.app.get(CalendarReadService);
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null, password: PASSWORD });
    admin = await cookieOf(account.address);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    // Harness không nối Google thật: test gắn client và AliasCalendarService trỏ tới máy chủ Calendar giả.
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
    calendars = new AliasCalendarService(new AliasCalendarRepository(pool), client, { company: { timezone: COMPANY_TZ } });
    Object.assign(read as object, { client, calendars });
    hubAddress = testAddress(`hub-${(sequence += 1)}-${Date.now()}`);
    const hubId = await seedHub(pool, { address: hubAddress });
    a = await alias(hubId, 'alias-a');
    b = await alias(hubId, 'alias-b');
  });

  async function cookieOf(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  async function alias(hubId: string, label: string): Promise<Alias> {
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`${label}-${sequence}-${Date.now()}`), password: PASSWORD });
    return { id: account.id, address: account.address, cookie: await cookieOf(account.address) };
  }
  const get = (path: string, cookie: string | null) => fetch(`${harness.baseUrl}${path}`, { headers: cookie === null ? {} : { cookie } });
  const ref = () => ({ flow: GOOGLE_FLOW.hub, mailbox: hubAddress });
  // Sự kiện do alias tạo như đường ghi của TK-08: người tổ chức ở extendedProperties.private.organizer (DSN-2/DM-07).
  async function seedEvent(owner: Alias, event: Record<string, unknown>) {
    const { calendarId } = await calendars.ensure(owner.id);
    const created = await client.insertEvent(ref(), calendarId, { extendedProperties: { private: { organizer: owner.address } }, ...event }, { timeZone: COMPANY_TZ });
    return { calendarId, id: created.id };
  }
  const resourceOf = (calendarId: string, id: string) => (fake.calendar(calendarId)!.events.get(id) as unknown as { resource: Record<string, unknown> }).resource;
  const fixtureEvent = (owner: Alias) =>
    seedEvent(owner, {
      id: detailRequest.params!.id,
      summary: 'Họp kế hoạch',
      start: { dateTime: '2026-11-12T10:00:00+07:00' },
      end: { dateTime: '2026-11-12T11:00:00+07:00' },
      location: 'Phòng 3',
      description: 'Chốt kế hoạch quý',
      attachments: [{ title: 'Agenda.pdf', mimeType: 'application/pdf', fileUrl: 'https://drive.google.com/file/d/1' }],
    });
  const eventsPath = (from: string, to: string) => `/api/calendar/events?from=${from}&to=${to}`;
  const fixtureEventsPath = () => eventsPath(eventsRequest.query!.from!, eventsRequest.query!.to!);

  it('SPEC-8/AC-04 không có phiên; gọi xem lịch: mọi yêu cầu bị từ chối, không chạm Google', async () => {
    for (const path of [fixtureEventsPath(), `/api/calendar/events/${detailRequest.params!.id}`]) {
      const response = await get(path, null);
      expect(response.status, path).toBe(401);
    }
    // Mọi route /api/calendar (cả tạo, sửa, RSVP, đồng bộ khi các task sau thêm) cần phiên: không route nào công khai.
    const routes = discoverRoutes(harness.app).filter((route) => route.path.startsWith('/api/calendar'));
    expect(routes.map((route) => `${route.method} ${route.path}`)).toEqual(expect.arrayContaining(['GET /api/calendar/events', 'GET /api/calendar/events/:id']));
    expect(routes.filter((route) => route.public)).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it('SPEC-8/AC-05 admin đã đăng nhập; gọi xem lịch: mọi yêu cầu bị từ chối, không chạm Google', async () => {
    for (const path of [fixtureEventsPath(), `/api/calendar/events/${detailRequest.params!.id}`]) {
      const response = await get(path, admin);
      expect(response.status, path).toBe(403);
      expect(((await response.json()) as { details?: { reason?: string } }).details?.reason, path).toBe('admin_has_no_mailbox');
    }
    const routes = discoverRoutes(harness.app).filter((route) => route.path.startsWith('/api/calendar'));
    expect(routes.filter((route) => route.roles?.length !== 1 || route.roles[0] !== 'alias')).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it('SPEC-8/AC-06 sự kiện E trên lịch alias B; alias A gửi id của E để đọc: trả "not found" giống id không tồn tại', async () => {
    const e = await fixtureEvent(b);
    await calendars.ensure(a.id);

    const foreign = await get(`/api/calendar/events/${e.id}`, a.cookie);
    const missing = await get('/api/calendar/events/khongtontai123', a.cookie);
    const malformed = await get(`/api/calendar/events/${encodeURIComponent('../x y')}`, a.cookie);

    for (const response of [foreign, missing, malformed]) {
      expect(response.status).toBe(404);
      const body = (await response.json()) as Record<string, unknown>;
      expect(body.code).toBe('NOT_FOUND');
      expect(body.details).toBeUndefined();
    }
    // B vẫn đọc được E: 404 của A không do E hỏng.
    expect((await get(`/api/calendar/events/${e.id}`, b.cookie)).status).toBe(200);
  });

  it('SPEC-8/AC-45 múi giờ công ty Asia/Ho_Chi_Minh, thiết bị người xem đặt UTC; A tạo sự kiện 09:00 và mở lịch: sự kiện lưu 09:00 theo múi giờ công ty và hiện 09:00', async () => {
    const saved = process.env.TZ;
    process.env.TZ = 'UTC';
    try {
      // Google có thể trả mốc theo UTC; app vẫn trả 09:00 theo múi giờ công ty.
      const { calendarId, id } = await seedEvent(a, { summary: 'Họp 9 giờ', start: { dateTime: '2026-11-12T02:00:00Z' }, end: { dateTime: '2026-11-12T03:00:00Z' } });
      expect((resourceOf(calendarId, id).start as { timeZone?: string }).timeZone).toBe(COMPANY_TZ);

      const response = await get(eventsPath('2026-11-12', '2026-11-12'), a.cookie);
      expect(response.status).toBe(200);
      const body = (await response.json()) as { timeZone: string; events: { start: string; end: string }[] };
      expect(body.timeZone).toBe(COMPANY_TZ);
      expect(body.events.map((event) => [event.start, event.end])).toEqual([['2026-11-12T09:00:00+07:00', '2026-11-12T10:00:00+07:00']]);

      const detail = (await (await get(`/api/calendar/events/${id}`, a.cookie)).json()) as { start: string };
      expect(detail.start).toBe('2026-11-12T09:00:00+07:00');
    } finally {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });

  it('SPEC-8/AC-86 sự kiện E đã hủy; A đọc hay chuẩn bị sửa, RSVP cho E: trả "not found", không gọi ghi nào tới Google', async () => {
    const e = await fixtureEvent(a);
    await client.deleteEvent(ref(), e.calendarId, e.id);
    const writesBefore = fake.calls.filter((call) => call.method !== 'GET').length;

    const response = await get(`/api/calendar/events/${e.id}`, a.cookie);
    expect(response.status).toBe(404);
    expect(((await response.json()) as { code: string }).code).toBe('NOT_FOUND');
    // loadOwnEvent là bước đầu của sửa và RSVP (TK-08 trở đi): sự kiện cancelled bị từ chối 404 trước mọi ghi.
    const refused = await read.loadOwnEvent(a.id, e.id).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(AppError);
    expect((refused as AppError).getStatus()).toBe(404);
    expect(fake.calls.filter((call) => call.method !== 'GET').length).toBe(writesBefore);
    // Danh sách cũng bỏ sự kiện đã hủy.
    expect(((await (await get(fixtureEventsPath(), a.cookie)).json()) as { events: unknown[] }).events).toEqual([]);
  });

  it('DSN-2/API-01 contract: fixtures/calendar-events.request.json trả đúng fixtures/calendar-events.response.json', async () => {
    const { calendarId, id } = await fixtureEvent(a);
    // Cuộc họp của người tổ chức như Google trả (conferenceData, DSN-2/DM-11).
    resourceOf(calendarId, id).conferenceData = { conferenceId: 'abc-defg-hij', entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }] };

    const response = await get(fixtureEventsPath(), a.cookie);

    expect(response.status).toBe(eventsResponse.status);
    expect(await response.json()).toEqual(eventsResponse.body);
  });

  it('DSN-2/API-01 contract: lịch không có sự kiện trả đúng fixtures/calendar-events.empty.response.json', async () => {
    const response = await get(fixtureEventsPath(), a.cookie);
    expect(response.status).toBe(emptyResponse.status);
    expect(await response.json()).toEqual(emptyResponse.body);
  });

  it('DSN-2/API-01: mở rộng lần lặp, đọc dùng singleEvents; to tính cả ngày đó', async () => {
    await seedEvent(a, { summary: 'Đứng lặp', start: { dateTime: '2026-11-13T08:00:00+07:00' }, end: { dateTime: '2026-11-13T08:15:00+07:00' }, recurrence: ['RRULE:FREQ=DAILY;COUNT=5'] });

    const body = (await (await get(fixtureEventsPath(), a.cookie)).json()) as { events: { title: string; start: string }[] };

    expect(body.events.map((event) => event.start)).toEqual(['2026-11-13T08:00:00+07:00', '2026-11-14T08:00:00+07:00', '2026-11-15T08:00:00+07:00']);
    expect(fake.calls.filter((call) => call.operation === 'events.list').every((call) => call.query.singleEvents === 'true')).toBe(true);
  });

  it('DSN-2/API-01: from sau to hoặc quá 42 ngày trả 400 không gọi Google; đúng 42 ngày được', async () => {
    await calendars.ensure(a.id);
    fake.calls.length = 0;
    for (const [from, to] of [['2026-11-15', '2026-11-09'], ['2026-11-01', '2026-12-13'], ['2026-02-30', '2026-03-01'], ['x', '2026-11-09']]) {
      expect((await get(eventsPath(from!, to!), a.cookie)).status, `${from} ${to}`).toBe(400);
    }
    expect((await get('/api/calendar/events', a.cookie)).status).toBe(400);
    expect(fake.callCount('events.list')).toBe(0);
    expect((await get(eventsPath('2026-11-01', '2026-12-12'), a.cookie)).status).toBe(200);
  });

  it('DSN-2/API-02 contract: fixtures/calendar-event-detail.request.json trả response cùng trường, kiểu và giá trị của fixtures/calendar-event-detail.response.json', async () => {
    const { calendarId, id } = await fixtureEvent(a);
    const guest = (detailResponse.body!.guests as { address: string }[])[0]!.address;
    resourceOf(calendarId, id).attendees = [{ email: guest, responseStatus: 'needsAction' }];
    resourceOf(calendarId, id).conferenceData = {
      conferenceId: 'abc-defg-hij',
      entryPoints: [
        { entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' },
        { entryPointType: 'phone', uri: 'tel:+84-28-1234-5678', label: '+84 28 1234 5678', pin: '123' },
      ],
    };
    const iCalUID = String(resourceOf(calendarId, id).iCalUID);
    await pool.query('INSERT INTO event_guest (account_id, ical_uid, address) VALUES ($1, $2, $3)', [a.id, iCalUID, guest]);

    const response = await get(`/api/calendar/events/${detailRequest.params!.id}`, a.cookie);

    expect(response.status).toBe(detailResponse.status);
    const body = (await response.json()) as Record<string, unknown>;
    expect(shape(body)).toEqual(shape(detailResponse.body));
    // Địa chỉ người tổ chức là địa chỉ alias A (fixture dùng địa chỉ thật, test dùng miền .invalid).
    expect(body).toEqual({ ...detailResponse.body, organizer: a.address });
  });

  it('DSN-2/API-02: link Meet chỉ có trong mô tả trả source text, link lạ không nhận; lời mời A là khách trả isGuest và myResponse', async () => {
    const { calendarId, id } = await seedEvent(b, {
      summary: 'Lời mời',
      start: { dateTime: '2026-11-12T14:00:00+07:00' },
      end: { dateTime: '2026-11-12T15:00:00+07:00' },
      description: 'Vào https://evil.example/abc-defg-hij hoặc https://meet.google.com/xyz-abcd-efg?authuser=1',
    });
    const resource = resourceOf(calendarId, id);
    resource.extendedProperties = { private: { organizer: a.address, fromSpam: '1' } };
    resource.attendees = [{ email: calendarId, responseStatus: 'tentative' }];
    await pool.query('INSERT INTO event_guest (account_id, ical_uid, address) VALUES ($1, $2, $3)', [b.id, String(resource.iCalUID), b.address.toLowerCase()]);

    const body = (await (await get(`/api/calendar/events/${id}`, b.cookie)).json()) as Record<string, unknown>;

    expect(body.meet).toEqual({ code: 'xyz-abcd-efg', joinUrl: 'https://meet.google.com/xyz-abcd-efg', dialIn: [], pin: null, source: 'text' });
    expect(body).toMatchObject({ hasMeet: true, fromSpam: true, isOrganizer: false, isGuest: true, myResponse: 'tentative', organizer: a.address });
    expect(body.guests).toEqual([{ address: b.address.toLowerCase(), response: 'tentative' }]);
  });

  // PLAN-9/TK-34: Meet chỉ có trong địa điểm hay mô tả (SRC-87#L23, SRC-90).
  const meetFromText = async (fields: { location?: string; description?: string }) => {
    const { id } = await seedEvent(b, { summary: 'Lời mời', start: { dateTime: '2026-11-19T13:00:00+07:00' }, end: { dateTime: '2026-11-19T14:00:00+07:00' }, ...fields });
    return (await (await get(`/api/calendar/events/${id}`, b.cookie)).json()) as Record<string, unknown>;
  };

  it('SPEC-8/AC-95 địa điểm là link Meet, không có conferenceData, mô tả trống: Join tới link đó, nguồn text', async () => {
    const body = await meetFromText({ location: 'https://meet.google.com/abc-defg-hij' });
    expect(body.meet).toEqual({ code: 'abc-defg-hij', joinUrl: 'https://meet.google.com/abc-defg-hij', dialIn: [], pin: null, source: 'text' });
    expect(body.hasMeet).toBe(true);
  });

  it('SPEC-8/AC-103 địa điểm thật của SRC-90 có chữ trước link Meet: vẫn nhận link', async () => {
    const body = await meetFromText({ location: 'Ho Chi Minh City, Ho Chi Minh, Vietnam; https://meet.google.com/iik-cozj-jmf' });
    expect(body.meet).toMatchObject({ joinUrl: 'https://meet.google.com/iik-cozj-jmf', source: 'text' });
    expect(body.location).toBe('Ho Chi Minh City, Ho Chi Minh, Vietnam; https://meet.google.com/iik-cozj-jmf');
  });

  it('SPEC-8/AC-96 địa điểm có host giả meet.google.com.evil.example: không có Meet', async () => {
    const body = await meetFromText({ location: 'https://meet.google.com.evil.example/abc-defg-hij' });
    expect(body.meet).toBeNull();
    expect(body.hasMeet).toBe(false);
  });

  it('SPEC-8/AC-79 mô tả "Tham gia: https://meet.google.com/xyz-wxyz-xyz." có dấu chấm cuối: Join tới xyz-wxyz-xyz', async () => {
    const body = await meetFromText({ description: 'Tham gia: https://meet.google.com/xyz-wxyz-xyz.' });
    expect(body.meet).toMatchObject({ code: 'xyz-wxyz-xyz', joinUrl: 'https://meet.google.com/xyz-wxyz-xyz', source: 'text' });
  });

  it('SPEC-8/AC-100 mô tả chỉ có mã trần "Mã đơn: abc-defg-hij": không có Meet', async () => {
    const body = await meetFromText({ description: 'Mã đơn: abc-defg-hij' });
    expect(body.meet).toBeNull();
  });

  it('SPEC-8/AC-101 địa điểm và mô tả có hai link khác nhau: địa điểm thắng, lưới có dấu cuộc họp', async () => {
    const body = await meetFromText({ location: 'https://meet.google.com/abc-defg-hij', description: 'https://meet.google.com/xyz-wxyz-xyz' });
    expect(body.meet).toMatchObject({ joinUrl: 'https://meet.google.com/abc-defg-hij', source: 'text' });
    const list = (await (await get('/api/calendar/events?from=2026-11-19&to=2026-11-19', b.cookie)).json()) as { hasMeet: boolean }[] | { events: { hasMeet: boolean }[] };
    const events = Array.isArray(list) ? list : list.events;
    expect(events.some((event) => event.hasMeet)).toBe(true);
  });

  // PLAN-9/TK-35: tệp đính kèm của sự kiện (SPEC-8/R-27).
  const slot19 = { start: { dateTime: '2026-11-19T13:00:00+07:00' }, end: { dateTime: '2026-11-19T14:00:00+07:00' } };
  const detailOf = async (id: string) => (await (await get(`/api/calendar/events/${id}`, b.cookie)).json()) as { attachments: { title: string }[] };

  it('SPEC-8/AC-97 sự kiện có "Agenda.pdf" và "Ke hoach" link Google: chi tiết trả hai tệp', async () => {
    const { id } = await seedEvent(b, {
      summary: 'Có tệp', ...slot19,
      attachments: [
        { title: 'Agenda.pdf', mimeType: 'application/pdf', fileUrl: 'https://drive.google.com/file/d/1' },
        { title: 'Ke hoach', mimeType: 'application/vnd.google-apps.document', fileUrl: 'https://docs.google.com/document/d/2' },
      ],
    });
    expect((await detailOf(id)).attachments).toEqual([
      { title: 'Agenda.pdf', mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1', fileId: null },
      { title: 'Ke hoach', mimeType: 'application/vnd.google-apps.document', url: 'https://docs.google.com/document/d/2', fileId: null },
    ]);
  });

  it('SPEC-8/AC-98 sự kiện không có tệp: attachments rỗng', async () => {
    const { id } = await seedEvent(b, { summary: 'Không tệp', ...slot19 });
    expect((await detailOf(id)).attachments).toEqual([]);
  });

  it('SPEC-8/AC-99 tệp link https://evil.example/login, user-info, http hay host giả bị bỏ; chỉ còn tệp Drive', async () => {
    const { id } = await seedEvent(b, {
      summary: 'Tệp lạ', ...slot19,
      attachments: [
        { title: 'Agenda.pdf', fileUrl: 'https://drive.google.com/file/d/1' },
        { title: 'Hoa don.pdf', fileUrl: 'https://evil.example/login' },
        { title: 'B.pdf', fileUrl: 'https://x@drive.google.com/file/d/3' },
        { title: 'C.pdf', fileUrl: 'http://drive.google.com/file/d/4' },
        { title: 'D.pdf', fileUrl: 'https://drive.google.com.evil.example/file/d/5' },
      ],
    });
    expect((await detailOf(id)).attachments.map((file) => file.title)).toEqual(['Agenda.pdf']);
  });

  it('SPEC-8/AC-137 chi tiết trả fileId của từng tệp (DSN-2/API-02 0.7.0) để form sửa giữ tệp cũ; tệp không có fileId trả null', async () => {
    const { id } = await seedEvent(b, {
      summary: 'Có tệp', ...slot19,
      attachments: [
        { title: 'Agenda.pdf', mimeType: 'application/pdf', fileUrl: 'https://drive.google.com/file/d/1', fileId: 'f1' },
        { title: 'Ke hoach', fileUrl: 'https://docs.google.com/document/d/2' },
      ],
    });
    const body = (await (await get(`/api/calendar/events/${id}`, b.cookie)).json()) as { attachments: { fileId: string | null }[] };
    expect(body.attachments.map((file) => file.fileId)).toEqual(['f1', null]);
  });

  it('SPEC-8/AC-139 khách (không là người tổ chức) xem chi tiết: fileId luôn null', async () => {
    const { calendarId, id } = await seedEvent(b, { summary: 'Có tệp', ...slot19, attachments: [{ title: 'Agenda.pdf', fileUrl: 'https://drive.google.com/file/d/1', fileId: 'f1' }] });
    resourceOf(calendarId, id).extendedProperties = { private: { organizer: a.address } };
    const body = (await (await get(`/api/calendar/events/${id}`, b.cookie)).json()) as { attachments: { fileId: string | null }[] };
    expect(body.attachments.map((file) => file.fileId)).toEqual([null]);
  });
});
