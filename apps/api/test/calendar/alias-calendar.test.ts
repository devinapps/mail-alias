import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { CALENDAR_SCOPE, CalendarClient } from '../../src/google/calendar.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GOOGLE_SCOPES, isGoogleScope } from '../../src/google/scopes';
import { DeferredWorkspacePreparer } from '../../src/provisioning/deferred-workspace-preparer';
import { GoogleWorkspacePreparer } from '../../src/provisioning/google-workspace-preparer';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FakeCalendar } from '../support/fake-calendar';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-9/TK-03, DSN-2/CMP-02, DSN-2/RZ-01, RZ-14: lịch alias trên hub, PostgreSQL thật và máy chủ Calendar giả qua HTTP thật.
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const HUB_DEFAULT_TZ = 'America/Los_Angeles';
const HUB = testAddress('hub-cal');

describe('lịch alias (PLAN-9/TK-03)', () => {
  const fake = new FakeCalendar();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let client: CalendarClient;
  let service: AliasCalendarService;
  let hubId: string;
  let alias: { id: string; address: string; role: string; hubId: string | null };

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'alias-cal-'));
    for (const file of ['0001_hub_account.sql', '0041_calendar.sql']) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
    await fake.stop();
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE alias_calendar, account, hub CASCADE');
    fake.reset();
    client = new CalendarClient({ getAccessToken: async ({ mailbox }) => `token-${mailbox}` }, { baseUrl: fake.baseUrl });
    service = new AliasCalendarService(new AliasCalendarRepository(pool), client, { company: { timezone: COMPANY_TZ } });
    hubId = await seedHub(pool, { address: HUB });
    alias = (await seedAccount(pool, { hubId, address: testAddress('alias-a') })).account;
  });

  const rows = async () => (await pool.query<{ account_id: string; calendar_id: string }>('SELECT account_id, calendar_id FROM alias_calendar')).rows;
  const accountRow = async (id: string) => (await pool.query('SELECT role, hub_id, state, address, display_name FROM account WHERE id = $1', [id])).rows[0];
  const provision = () => new GoogleWorkspacePreparer(new AliasCalendarRepository(pool), service, new DeferredWorkspacePreparer()).ensureCalendar(GOOGLE_FLOW.hub, { address: alias.address, hubAddress: HUB });
  const dropOnGoogle = (calendarId: string): void => void (Reflect.get(fake, 'calendars') as Map<string, unknown>).delete(calendarId);

  it('DSN-2/IC-07, DEC-05: scope calendar có trong GOOGLE_SCOPES, calendar_readonly giữ cho health check', () => {
    expect(GOOGLE_SCOPES.calendar).toBe('https://www.googleapis.com/auth/calendar');
    expect(GOOGLE_SCOPES.calendar_readonly).toBe('https://www.googleapis.com/auth/calendar.readonly');
    expect(isGoogleScope(CALENDAR_SCOPE)).toBe(true);
  });

  it('SPEC-8/AC-01 alias A mới cấp phát, đã có lịch; A mở Calendar hai lần: không lịch mới nào được tạo, cả hai lần dùng cùng một lịch', async () => {
    await provision();
    const created = (await rows())[0]!.calendar_id;
    const before = fake.callCount('calendars.insert');

    const first = await service.ensure(alias.id);
    const second = await service.ensure(alias.id);

    expect(before).toBe(1);
    expect(fake.callCount('calendars.insert')).toBe(1);
    expect(first.calendarId).toBe(created);
    expect(second.calendarId).toBe(created);
    expect(await rows()).toEqual([{ account_id: alias.id, calendar_id: created }]);
  });

  it('SPEC-8/AC-02 lịch của A đã bị xóa thẳng trong tài khoản hub; A mở Calendar: đúng một lịch mới được tạo và gắn cho A, vai trò và hub của A không đổi', async () => {
    await provision();
    const old = (await rows())[0]!.calendar_id;
    const accountBefore = await accountRow(alias.id);
    dropOnGoogle(old);

    const opened = await service.ensure(alias.id);

    expect(fake.callCount('calendars.insert')).toBe(2);
    expect(opened.calendarId).not.toBe(old);
    expect(fake.calendar(opened.calendarId)).toBeDefined();
    expect(await rows()).toEqual([{ account_id: alias.id, calendar_id: opened.calendarId }]);
    expect(await accountRow(alias.id)).toEqual(accountBefore);
    expect((await accountRow(alias.id)).role).toBe('alias');
    expect((await accountRow(alias.id)).hub_id).toBe(hubId);
    // Mở lần nữa: không tạo thêm.
    await service.ensure(alias.id);
    expect(fake.callCount('calendars.insert')).toBe(2);
  });

  it('SPEC-8/AC-03 hub có sự kiện trên lịch riêng của hộp thư hub; A mở tuần chứa sự kiện đó: sự kiện của hub không hiện', async () => {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: HUB };
    const hubOwn = await client.insertCalendar(ref, { summary: HUB }, { timeZone: COMPANY_TZ });
    await client.insertEvent(ref, hubOwn.id, { summary: 'Hop rieng cua hub', start: { dateTime: '2026-11-10T09:00:00+07:00' }, end: { dateTime: '2026-11-10T10:00:00+07:00' } }, { timeZone: COMPANY_TZ });

    const opened = await service.ensure(alias.id);
    const week = await client.listEvents(ref, opened.calendarId, { timeMin: '2026-11-09T00:00:00+07:00', timeMax: '2026-11-16T00:00:00+07:00' });

    expect(opened.calendarId).not.toBe(hubOwn.id);
    expect(opened.calendarId).not.toBe('primary');
    expect(week.items.map((event) => event.summary)).not.toContain('Hop rieng cua hub');
    // SPEC-8/R-01: app không bao giờ đọc hay ghi lịch riêng của hộp thư hub.
    expect(fake.calls.some((call) => call.path.includes('/calendars/primary'))).toBe(false);
  });

  it('SPEC-8/AC-77 alias A từ app cũ chưa có lịch; A mở Calendar lần đầu: đúng một lịch được tạo bù và gắn cho A', async () => {
    expect(await rows()).toEqual([]);

    const [one, two] = await Promise.all([service.ensure(alias.id), service.ensure(alias.id)]);

    expect(fake.callCount('calendars.insert')).toBe(1);
    expect(one.calendarId).toBe(two.calendarId);
    expect(await rows()).toEqual([{ account_id: alias.id, calendar_id: one.calendarId }]);
    expect(fake.calendar(one.calendarId)?.summary).toBe(alias.address);
  });

  it('SPEC-8/AC-85 alias mới; lịch alias được tạo: lịch có múi giờ là múi giờ công ty, không phải múi giờ mặc định của hub', async () => {
    await provision();
    const calendarId = (await rows())[0]!.calendar_id;
    expect(fake.calendar(calendarId)?.timeZone).toBe(COMPANY_TZ);

    // Lịch bị đổi sang múi giờ mặc định của hub: lần mở kế tiếp patch lại múi giờ công ty.
    fake.calendar(calendarId)!.timeZone = HUB_DEFAULT_TZ;
    const opened = await service.ensure(alias.id);

    expect(opened).toEqual({ calendarId, timeZone: COMPANY_TZ });
    expect(fake.callCount('calendars.patch')).toBe(1);
    expect(fake.calendar(calendarId)?.timeZone).toBe(COMPANY_TZ);
  });

  it('DSN-2/RZ-01: hasCalendar của bước cấp phát đọc lại bằng calendars.get', async () => {
    const preparer = new GoogleWorkspacePreparer(new AliasCalendarRepository(pool), service, new DeferredWorkspacePreparer());
    const target = { address: alias.address, hubAddress: HUB };
    expect(await preparer.hasCalendar(GOOGLE_FLOW.hub, target)).toBe(false);
    await preparer.ensureCalendar(GOOGLE_FLOW.hub, target);
    expect(await preparer.hasCalendar(GOOGLE_FLOW.hub, target)).toBe(true);
    dropOnGoogle((await rows())[0]!.calendar_id);
    expect(await preparer.hasCalendar(GOOGLE_FLOW.hub, target)).toBe(false);
  });
});
