import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { CalendarReadService } from '../../src/calendar/calendar-read.service';
import { CalendarWriteService } from '../../src/calendar/calendar-write.service';
import { EventFilesService } from '../../src/calendar/event-files.service';
import { CalendarMailer } from '../../src/calendar/mailer/calendar-mailer';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { ownerTag } from '../../src/drive/owner-tag';
import { CalendarClient } from '../../src/google/calendar.client';
import { DriveClient } from '../../src/google/drive.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeCalendar } from '../support/fake-calendar';
import { FakeDrive } from '../support/fake-drive';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-40, DSN-2/RZ-29, API-03, API-04, API-12: gắn tệp Drive vào sự kiện qua HTTP thật, PostgreSQL thật, Calendar, Gmail, Drive giả.
const PASSWORD = 'Aa1!aaaa';
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const K = 'k@example.com';
const M = 'm@example.com';
const request = (JSON.parse(readFileSync(join(__dirname, '../../../../fixtures/calendar-create.request.json'), 'utf8')) as { body: Record<string, unknown> }).body;

// Phần text/calendar (base64 đã giải, dòng đã mở gập) của một thư đã gửi.
const calendarPart = (raw: string): string => {
  const boundary = /multipart\/alternative; boundary="([^"]+)"/.exec(raw)![1]!;
  const chunk = raw.split(`--${boundary}`).find((part) => part.includes('Content-Type: text/calendar'))!;
  const body = chunk.slice(chunk.indexOf('\r\n\r\n') + 4);
  return Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/\r\n[ \t]/g, '');
};

interface Alias {
  id: string;
  address: string;
  cookie: string;
}

describe('gắn tệp cho sự kiện (PLAN-9/TK-40)', () => {
  const calendarFake = new FakeCalendar();
  const gmailFake = new FakeGmail();
  const driveFake = new FakeDrive();
  let harness: Harness;
  let pool: Pool;
  let read: CalendarReadService;
  let write: CalendarWriteService;
  let files: EventFilesService;
  let client: CalendarClient;
  let calendars: AliasCalendarService;
  let hubAddress: string;
  let hubId: string;
  let a: Alias;
  let sequence = 0;

  beforeAll(async () => {
    await calendarFake.start();
    await gmailFake.start();
    await driveFake.start();
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0041_calendar.sql'), 'utf8'));
    read = harness.app.get(CalendarReadService);
    write = harness.app.get(CalendarWriteService);
    files = harness.app.get(EventFilesService);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await calendarFake.stop();
    await gmailFake.stop();
    await driveFake.stop();
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const newAlias = async (name: string): Promise<Alias> => {
    const { account } = await seedAccount(pool, { hubId, address: testAddress(`${name}-${sequence}-${Date.now()}`), password: PASSWORD });
    return { id: account.id, address: account.address, cookie: await login(account.address) };
  };

  beforeEach(async () => {
    calendarFake.reset();
    gmailFake.reset();
    driveFake.reset();
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: calendarFake.baseUrl });
    calendars = new AliasCalendarService(new AliasCalendarRepository(pool), client, { company: { timezone: COMPANY_TZ } });
    const config = { company: { timezone: COMPANY_TZ } };
    Object.assign(read as object, { client, calendars, config });
    const mailer = new CalendarMailer(new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: gmailFake.baseUrl }));
    Object.assign(write as object, { client, calendars, mailer, config, meetWaitMs: 10_000, meetPollMs: 20 });
    Object.assign(files as object, { drive: new DriveClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: driveFake.baseUrl }) });
    hubAddress = testAddress(`hub-${(sequence += 1)}-${Date.now()}`);
    driveFake.hubAddress = hubAddress;
    hubId = await seedHub(pool, { address: hubAddress });
    a = await newAlias('alias-a');
    gmailFake.addMailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);
  });

  const headers = (cookie = a.cookie) => ({ 'content-type': 'application/json', cookie });
  const agenda = () => driveFake.seed({ name: 'Agenda.pdf', mimeType: 'application/pdf', appProperties: ownerTag(a.id) });
  const post = (body: Record<string, unknown>) => fetch(`${harness.baseUrl}/api/calendar/events`, { method: 'POST', headers: headers(), body: JSON.stringify({ ...request, addMeet: false, ...body }) });
  const patch = (id: string, scope: string, body: Record<string, unknown>, cookie = a.cookie) =>
    fetch(`${harness.baseUrl}/api/calendar/events/${id}?scope=${scope}`, { method: 'PATCH', headers: headers(cookie), body: JSON.stringify(body) });
  const shareFiles = (id: string, cookie = a.cookie) => fetch(`${harness.baseUrl}/api/calendar/events/${id}/share-files`, { method: 'POST', headers: headers(cookie) });
  const create = async (body: Record<string, unknown>): Promise<{ id: string; shareFailed?: string[] }> => {
    const response = await post(body);
    expect(response.status).toBe(201);
    const json = (await response.json()) as { event: { id: string }; shareFailed?: string[] };
    return { id: json.event.id, ...(json.shareFailed === undefined ? {} : { shareFailed: json.shareFailed }) };
  };
  const detail = async (id: string) =>
    (await (await fetch(`${harness.baseUrl}/api/calendar/events/${id}`, { headers: { cookie: a.cookie } })).json()) as { attachments: { title: string; url: string }[] };
  const readers = (fileId: string) => driveFake.file(fileId)!.permissions.filter((p) => p.role === 'reader').map((p) => p.emailAddress).sort();
  const sent = () => gmailFake.mailbox(hubAddress).sent;

  it('SPEC-8/AC-132 A tạo sự kiện, khách k@example.com, gắn "Agenda.pdf"; lưu: sự kiện có tệp với link Drive; thư mời mang tệp; k có quyền reader, đọc lại thấy, Google không gửi thư thông báo', async () => {
    const file = agenda();
    const body = await create({ guests: [K], attachments: [{ fileId: file.id }] });

    expect(body.shareFailed).toBeUndefined();
    const attachments = (await detail(body.id)).attachments;
    expect(attachments).toHaveLength(1);
    expect(attachments[0]!.title).toBe('Agenda.pdf');
    expect(attachments[0]!.url).toMatch(/^https:\/\/drive\.google\.com\//);
    expect(calendarFake.calls.find((call) => call.operation === 'events.insert')!.query.supportsAttachments).toBe('true');
    expect(sent()).toHaveLength(1);
    expect(calendarPart(sent()[0]!.raw)).toContain(`ATTACH;FILENAME=Agenda.pdf;FMTTYPE=application/pdf:${attachments[0]!.url}`);
    expect(readers(file.id)).toEqual([K]);
    const creates = driveFake.calls.filter((call) => call.operation === 'permissions.create');
    expect(creates.map((call) => call.query.sendNotificationEmail)).toEqual(['false']);
    expect(creates[0]!.body).toMatchObject({ type: 'user', role: 'reader', emailAddress: K });
    expect(driveFake.callCount('permissions.list')).toBeGreaterThanOrEqual(1);
  });

  it('SPEC-8/AC-133 lưu với 5 tệp thành công; yêu cầu 6 tệp bị từ chối và không lưu', async () => {
    const five = Array.from({ length: 5 }, (_, i) => driveFake.seed({ name: `f${i}.pdf`, mimeType: 'application/pdf', appProperties: ownerTag(a.id) }));
    const ok = await create({ guests: [], attachments: five.map((f) => ({ fileId: f.id })) });
    expect((await detail(ok.id)).attachments).toHaveLength(5);

    const sixth = driveFake.seed({ name: 'f5.pdf', mimeType: 'application/pdf', appProperties: ownerTag(a.id) });
    const inserts = calendarFake.callCount('events.insert');
    const response = await post({ guests: [], attachments: [...five, sixth].map((f) => ({ fileId: f.id })) });
    expect(response.status).toBe(422);
    expect(calendarFake.callCount('events.insert')).toBe(inserts);
  });

  it('SPEC-8/AC-134 tệp thuộc Drive của alias B; A lưu sự kiện gắn tệp đó: từ chối như tệp không tồn tại; không có sự kiện nào được tạo', async () => {
    const b = await newAlias('alias-b');
    const foreign = driveFake.seed({ name: 'B.pdf', mimeType: 'application/pdf', appProperties: ownerTag(b.id) });
    const owned = await post({ guests: [], attachments: [{ fileId: foreign.id }] });
    const missing = await post({ guests: [], attachments: [{ fileId: 'khong-ton-tai' }] });
    expect(owned.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(((await owned.json()) as { code: string }).code).toBe(((await missing.json()) as { code: string }).code);
    expect(calendarFake.callCount('events.insert')).toBe(0);
  });

  it('SPEC-8/AC-135 khách gồm k@example.com và alias C cùng hub với A; lưu gắn "Agenda.pdf": k có quyền xem; C không được cấp và không báo lỗi', async () => {
    const c = await newAlias('alias-c');
    gmailFake.mailbox(hubAddress).setSendAs([{ sendAsEmail: a.address, verificationStatus: 'accepted' }]);
    const file = agenda();
    const body = await create({ guests: [K, c.address, hubAddress], attachments: [{ fileId: file.id }] });
    expect(body.shareFailed).toBeUndefined();
    expect(readers(file.id)).toEqual([K]);
    expect(driveFake.calls.filter((call) => call.operation === 'permissions.create').map((call) => (call.body as { emailAddress: string }).emailAddress)).toEqual([K]);
  });

  it('SPEC-8/AC-136 Google từ chối cấp quyền cho k; lưu: sự kiện có trên lịch, thư mời đã gửi, báo shareFailed [k]; thử lại khi Google đã nhận thì xong', async () => {
    const file = agenda();
    driveFake.failNext('permissions.create', { status: 403, reason: 'forbidden' });
    const response = await post({ guests: [K], attachments: [{ fileId: file.id }] });
    expect(response.status).toBe(201);
    const body = (await response.json()) as { event: { id: string }; outcome: string; shareFailed?: string[] };
    expect(body.outcome).toBe('sent');
    expect(body.shareFailed).toEqual([K]);
    expect(sent()).toHaveLength(1);
    expect(readers(file.id)).toEqual([]);

    const retry = await shareFiles(body.event.id);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ failed: [] });
    expect(readers(file.id)).toEqual([K]);
  });

  it('SPEC-8/AC-137 sự kiện có "Agenda.pdf", khách k; A sửa thêm khách m: m được cấp quyền xem', async () => {
    const file = agenda();
    const { id } = await create({ guests: [K], attachments: [{ fileId: file.id }] });
    const response = await patch(id, 'all', { guests: [K, M] });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { shareFailed?: string[] }).shareFailed).toBeUndefined();
    expect(readers(file.id)).toEqual([K, M]);
  });

  it('SPEC-8/AC-138 sự kiện có "Agenda.pdf", k đã có quyền xem; A sửa gỡ tệp: sự kiện không còn tệp; quyền của k vẫn còn', async () => {
    const file = agenda();
    const { id } = await create({ guests: [K], attachments: [{ fileId: file.id }] });
    const response = await patch(id, 'all', { attachments: [] });
    expect(response.status).toBe(200);
    expect((await detail(id)).attachments).toEqual([]);
    expect(readers(file.id)).toEqual([K]);
    expect(driveFake.callCount('permissions.delete')).toBe(0);
  });

  it('SPEC-8/AC-139 B là khách của sự kiện do A tổ chức; B không gắn được tệp (R-03)', async () => {
    const b = await newAlias('alias-b');
    const { calendarId } = await calendars.ensure(b.id);
    const event = await client.insertEvent(
      { flow: GOOGLE_FLOW.hub, mailbox: hubAddress },
      calendarId,
      { summary: 'Họp', start: { dateTime: '2026-11-12T10:00:00+07:00' }, end: { dateTime: '2026-11-12T11:00:00+07:00' }, organizer: { email: a.address }, extendedProperties: { private: { organizer: a.address } } },
      { timeZone: COMPANY_TZ },
    );
    const file = driveFake.seed({ name: 'B.pdf', mimeType: 'application/pdf', appProperties: ownerTag(b.id) });
    expect((await patch(event.id, 'all', { attachments: [{ fileId: file.id }] }, b.cookie)).status).toBe(403);
    expect((await shareFiles(event.id, b.cookie)).status).toBe(403);
    expect(driveFake.callCount('permissions.create')).toBe(0);
  });

  it('SPEC-8/AC-140 yêu cầu lưu với cùng fileId hai lần: sự kiện lưu một tệp', async () => {
    const file = agenda();
    const { id } = await create({ guests: [K], attachments: [{ fileId: file.id }, { fileId: file.id }] });
    expect((await detail(id)).attachments).toHaveLength(1);
  });

  it('SPEC-8/AC-141 sự kiện lặp hằng tuần có "Agenda.pdf"; yêu cầu sửa scope=this có attachments: 422', async () => {
    const file = agenda();
    const { id } = await create({ guests: [], recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4', attachments: [{ fileId: file.id }] });
    const list = (await (await fetch(`${harness.baseUrl}/api/calendar/events?from=2026-11-19&to=2026-11-19`, { headers: { cookie: a.cookie } })).json()) as { events: { id: string }[] };
    const instance = list.events[0]!.id;
    const patches = calendarFake.callCount('events.patch');
    const response = await patch(instance, 'this', { title: 'Đổi', attachments: [] });
    expect(response.status).toBe(422);
    expect(calendarFake.callCount('events.patch')).toBe(patches);
    expect((await detail(id)).attachments).toHaveLength(1);
  });

  it('SPEC-8/AC-143 kết quả một phần với k; A gỡ k và thêm m rồi thử lại chia sẻ: m được cấp, k không được cấp', async () => {
    const file = agenda();
    driveFake.failNext('permissions.create', { status: 403, reason: 'forbidden' });
    const created = await create({ guests: [K], attachments: [{ fileId: file.id }] });
    expect(created.shareFailed).toEqual([K]);
    expect((await patch(created.id, 'all', { guests: [M] })).status).toBe(200);

    const retry = await shareFiles(created.id);
    expect(await retry.json()).toEqual({ failed: [] });
    expect(readers(file.id)).toEqual([M]);
  });

  // PLAN-9/TK-42: giữ tệp cũ khi sửa (DSN-2 0.7.0, SRC-106).
  const attachDirect = async (eventId: string, attachments: { fileUrl: string; title: string; fileId?: string }[]) => {
    const { calendarId } = await calendars.ensure(a.id);
    await client.patchEvent({ flow: GOOGLE_FLOW.hub, mailbox: hubAddress }, calendarId, eventId, { attachments }, { timeZone: COMPANY_TZ });
  };

  it('SPEC-8/AC-137 chỉ sửa tiêu đề: tệp cũ còn nguyên', async () => {
    const file = agenda();
    const { id } = await create({ guests: [K], attachments: [{ fileId: file.id }] });
    expect((await patch(id, 'all', { title: 'Họp mới' })).status).toBe(200);
    expect((await detail(id)).attachments.map((x: { title: string }) => x.title)).toEqual(['Agenda.pdf']);
  });

  it('SPEC-8/AC-137 tệp đã có trên sự kiện không thuộc Drive của A: gửi lại fileId đó khi sửa vẫn được, không bị kiểm lại', async () => {
    const { id } = await create({ guests: [K] });
    const b = await newAlias('alias-b2');
    const foreign = driveFake.seed({ name: 'B.pdf', mimeType: 'application/pdf', appProperties: ownerTag(b.id) });
    await attachDirect(id, [{ fileUrl: `https://drive.google.com/file/d/${foreign.id}`, title: 'B.pdf', fileId: foreign.id }]);
    expect((await patch(id, 'all', { title: 'X', attachments: [{ fileId: foreign.id }] })).status).toBe(200);
    expect((await detail(id)).attachments.map((x: { title: string }) => x.title)).toEqual(['B.pdf']);
  });

  it('SPEC-8/AC-138 tệp cũ không có fileId: giữ bằng url khi sửa; gỡ thì mất; url không khớp tệp nào thì 422', async () => {
    const { id } = await create({ guests: [K] });
    const url = 'https://drive.google.com/file/d/old';
    await attachDirect(id, [{ fileUrl: url, title: 'Cu.pdf' }]);
    expect((await patch(id, 'all', { attachments: [{ url }] })).status).toBe(200);
    expect((await detail(id)).attachments.map((x: { title: string }) => x.title)).toEqual(['Cu.pdf']);
    expect((await patch(id, 'all', { attachments: [{ url: 'https://drive.google.com/file/d/khac' }] })).status).toBe(422);
    expect((await patch(id, 'all', { attachments: [] })).status).toBe(200);
    expect((await detail(id)).attachments).toEqual([]);
  });

  // PLAN-9/TK-43: khối "Tệp đính kèm:" trong mô tả của thư (DSN-2 0.8.0, SRC-107).
  const BLOCK = 'Tệp đính kèm:';
  const descriptionOf = (raw: string): string => {
    const match = /^DESCRIPTION:(.*)$/m.exec(calendarPart(raw));
    return match === null ? '' : match[1]!.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  };
  const storedDescription = (): unknown => (calendarFake.calls.filter((call) => call.operation === 'events.insert').at(-1)!.body as { description?: string }).description;
  const urlOf = async (id: string): Promise<string> => (await detail(id)).attachments[0]!.url;

  it('SPEC-8/AC-146 mô tả "Họp quý", khách k, gắn "Agenda.pdf": mô tả thư có khối tệp; mô tả lưu trên Google chỉ "Họp quý"', async () => {
    const { id } = await create({ guests: [K], description: 'Họp quý', attachments: [{ fileId: agenda().id }] });
    expect(descriptionOf(sent()[0]!.raw)).toBe(`Họp quý\n\n${BLOCK}\nAgenda.pdf: ${await urlOf(id)}`);
    expect(storedDescription()).toBe('Họp quý');
  });

  it('SPEC-8/AC-147 sự kiện có "Agenda.pdf" gửi k; A thêm m và đổi tiêu đề: thư cập nhật gửi k và thư mời gửi m đều có khối', async () => {
    const { id } = await create({ guests: [K], attachments: [{ fileId: agenda().id }] });
    expect((await patch(id, 'all', { title: 'Họp mới', guests: [K, M] })).status).toBe(200);
    const later = sent().slice(1);
    expect(later).toHaveLength(2);
    for (const mail of later) expect(descriptionOf(mail.raw)).toContain(`${BLOCK}\nAgenda.pdf: ${await urlOf(id)}`);
  });

  it('SPEC-8/AC-148 sự kiện không có tệp: thư mời và thư cập nhật không có khối', async () => {
    const { id } = await create({ guests: [K], description: 'Họp quý' });
    expect((await patch(id, 'all', { title: 'Họp mới' })).status).toBe(200);
    expect(sent()).toHaveLength(2);
    for (const mail of sent()) expect(descriptionOf(mail.raw)).not.toContain(BLOCK);
  });

  it('SPEC-8/AC-149 thư hủy không có khối; thư gửi lại sau khi gửi lỗi có khối', async () => {
    const { id } = await create({ guests: [K], attachments: [{ fileId: agenda().id }] });
    expect((await fetch(`${harness.baseUrl}/api/calendar/events/${id}?scope=all`, { method: 'DELETE', headers: headers() })).status).toBeLessThan(300);
    const cancel = sent().at(-1)!;
    expect(calendarPart(cancel.raw)).toContain('METHOD:CANCEL');
    expect(descriptionOf(cancel.raw)).not.toContain(BLOCK);

    gmailFake.failNext('messages.send', { status: 400 });
    const failed = await post({ guests: [K], attachments: [{ fileId: agenda().id }] });
    const partial = (await failed.json()) as { outcome: string; event: { id: string } };
    expect(partial.outcome).toBe('partial');
    const before = sent().length;
    const eventId = partial.event.id;
    expect((await fetch(`${harness.baseUrl}/api/calendar/events/${eventId}/resend`, { method: 'POST', headers: headers() })).status).toBeLessThan(300);
    expect(sent().length).toBe(before + 1);
    expect(descriptionOf(sent().at(-1)!.raw)).toContain(BLOCK);
  });

  it('SPEC-8/AC-150 mô tả rỗng không Meet: thư chỉ có khối; mô tả có Meet: mô tả, Meet, khối theo thứ tự, Meet một lần', async () => {
    const first = await create({ guests: [K], description: '', attachments: [{ fileId: agenda().id }] });
    expect(descriptionOf(sent()[0]!.raw)).toBe(`${BLOCK}\nAgenda.pdf: ${await urlOf(first.id)}`);
    const second = await create({ guests: [K], description: 'Họp quý', addMeet: true, attachments: [{ fileId: agenda().id }] });
    const text = descriptionOf(sent()[1]!.raw);
    const meet = /https:\/\/meet\.google\.com\/\S+/.exec(text)![0];
    expect(text).toBe(`Họp quý\n\n${meet}\n\n${BLOCK}\nAgenda.pdf: ${await urlOf(second.id)}`);
  });

  it('SPEC-8/AC-151 tên tệp xuống dòng, rỗng, có ký tự đặc biệt và dài; link ngoài Drive bị bỏ; mô tả lưu không có khối', async () => {
    const newline = driveFake.seed({ name: 'a\nb: https://x', mimeType: 'application/pdf', appProperties: ownerTag(a.id) });
    const empty = driveFake.seed({ name: '', mimeType: 'application/pdf', appProperties: ownerTag(a.id) });
    const long = `x, y; z\\ ${'đ'.repeat(60)}.pdf`;
    const odd = driveFake.seed({ name: long, mimeType: 'application/pdf', appProperties: ownerTag(a.id) });
    const { id } = await create({ guests: [K], description: '', attachments: [newline, empty, odd].map((f) => ({ fileId: f.id })) });
    const kept = (await detail(id)).attachments.map((x) => ({ fileUrl: x.url, title: x.title }));
    await attachDirect(id, [...kept, { fileUrl: 'http://evil.example/x', title: 'Ngoai.pdf' }]);
    const lines = (text: string) => text.split('\n').filter((line) => line.length > 0);
    const created = lines(descriptionOf(sent()[0]!.raw));
    expect(created[0]).toBe(BLOCK);
    expect(created).toHaveLength(4);
    expect(created[1]).toMatch(/^a b: https:\/\/x: https:\/\/drive\.google\.com\//);
    expect(created[2]).toMatch(/^https:\/\/drive\.google\.com\//);
    expect(created[3]).toMatch(new RegExp(`^${long.replace(/[\\.]/g, '\\$&')}: https://drive\\.google\\.com/`));
    expect((await patch(id, 'all', { title: 'Sửa' })).status).toBe(200);
    expect(descriptionOf(sent().at(-1)!.raw)).not.toContain('Ngoai.pdf');
    expect(storedDescription() ?? '').not.toContain(BLOCK);
  });
});
