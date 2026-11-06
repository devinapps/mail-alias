import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AliasCalendarRepository } from '../../src/calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../../src/calendar/alias-calendar/alias-calendar.service';
import { CalendarController } from '../../src/calendar/calendar.controller';
import { CalendarReadService } from '../../src/calendar/calendar-read.service';
import { CalendarWriteService } from '../../src/calendar/calendar-write.service';
import { CalendarMailer } from '../../src/calendar/mailer/calendar-mailer';
import type { RsvpService } from '../../src/calendar/rsvp.service';
import { InvitationSyncService } from '../../src/calendar/sync/invitation-sync.service';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { CalendarClient } from '../../src/google/calendar.client';
import { createFederatedTokenProvider } from '../../src/google/federated-token';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import type { GoogleScope } from '../../src/google/scopes';
import { TokenProvider } from '../../src/google/token-provider';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

// PLAN-9/TK-22, DSN-2/RSK-02: RSVP cùng hub với Google THẬT. Chỉ chạy khi GOOGLE_REAL=1 và đủ biến môi trường bên dưới
// (cách chạy ở infra/ops/calendar-scope-runbook.md); mặc định bị bỏ qua, không gọi Google.
const ENV = {
  hub: process.env.GOOGLE_REAL_HUB,
  aliasA: process.env.GOOGLE_REAL_ALIAS_A,
  aliasB: process.env.GOOGLE_REAL_ALIAS_B,
  serviceAccount: process.env.GOOGLE_REAL_SERVICE_ACCOUNT,
  wifAudience: process.env.GOOGLE_REAL_WIF_AUDIENCE,
  awsRegion: process.env.GOOGLE_REAL_AWS_REGION,
};
const enabled = process.env.GOOGLE_REAL === '1' && Object.values(ENV).every((value) => value !== undefined && value !== '');
const COMPANY_TZ = 'Asia/Ho_Chi_Minh';
const SYNC_WAIT_MS = 180_000;
const SYNC_POLL_MS = 10_000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

vi.setConfig({ testTimeout: 600_000 });

describe.skipIf(!enabled)('RSVP cùng hub với Google thật (PLAN-9/TK-22)', () => {
  let harness: Harness;
  let pool: Pool;
  let client: CalendarClient;
  let write: CalendarWriteService;
  let rsvp: RsvpService;
  let sync: InvitationSyncService;
  let calendars: AliasCalendarService;
  let a: string;
  let b: string;
  let created: { calendarId: string; id: string } | undefined;
  let imported: { calendarId: string; id: string } | undefined;
  const ref = () => ({ flow: GOOGLE_FLOW.hub, mailbox: ENV.hub! });

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0041_calendar.sql'), 'utf8'));
    const tokens = new TokenProvider({
      serviceAccount: ENV.serviceAccount!,
      federatedToken: createFederatedTokenProvider({ audience: ENV.wifAudience!, region: ENV.awsRegion! }),
      logger: createLogger(),
    });
    const auth = { getAccessToken: ({ mailbox, scope }: { mailbox: string; scope: GoogleScope }) => tokens.getToken({ subject: mailbox, scope }) };
    client = new CalendarClient(auth);
    const gmail = new GmailMailClient(auth);
    const config = { company: { timezone: COMPANY_TZ } };
    const repository = new AliasCalendarRepository(pool);
    calendars = new AliasCalendarService(repository, client, config);
    const mailer = new CalendarMailer(gmail);
    const read = harness.app.get(CalendarReadService);
    write = harness.app.get(CalendarWriteService);
    rsvp = harness.app.get(CalendarController).rsvps;
    Object.assign(read as object, { client, calendars, config });
    Object.assign(write as object, { client, calendars, mailer, config });
    Object.assign(rsvp as object, { client, mailer, config });
    sync = new InvitationSyncService(pool, repository, config, calendars, client, gmail);

    const hubId = await seedHub(pool, { address: ENV.hub });
    a = (await seedAccount(pool, { hubId, address: ENV.aliasA })).account.id;
    b = (await seedAccount(pool, { hubId, address: ENV.aliasB })).account.id;
  }, 240_000);

  afterAll(async () => {
    // Dọn sự kiện của A (người tổ chức) và bản B đã nhập trên hub thật.
    if (created !== undefined) await client.deleteEvent(ref(), created.calendarId, created.id).catch(() => undefined);
    if (imported !== undefined) await client.deleteEvent(ref(), imported.calendarId, imported.id).catch(() => undefined);
    await harness?.close();
  });

  it('SPEC-8/AC-36 Alias B cùng hub với A, B là khách sự kiện A tổ chức; B chọn Yes, chạy 5 lần liên tiếp: mỗi lần câu trả lời đọc lại là accepted', async () => {
    const start = new Date(Date.now() + 7 * 24 * 3_600_000);
    start.setUTCMinutes(0, 0, 0);
    const end = new Date(start.getTime() + 3_600_000);
    const result = await write.create(a, {
      title: `SPEC-8/AC-36 ${Date.now()}`,
      start: start.toISOString(),
      end: end.toISOString(),
      allDay: false,
      guests: [ENV.aliasB!],
      addMeet: false,
    });
    expect(result.outcome).toBe('sent');
    created = { calendarId: (await calendars.ensure(a)).calendarId, id: result.event.id };

    // Lời mời A gửi tới B về hộp thư hub; đường nhận lời mời (DSN-2/RZ-08) đưa nó vào lịch của B.
    const { calendarId: calendarB } = await calendars.ensure(b);
    let eventB: string | undefined;
    for (let waited = 0; eventB === undefined && waited <= SYNC_WAIT_MS; waited += SYNC_POLL_MS) {
      await sync.syncOnce(b);
      const iCalUID = (await client.getEvent(ref(), created.calendarId, created.id)).iCalUID!;
      eventB = (await client.listEvents(ref(), calendarB, { iCalUID, singleEvents: false })).items[0]?.id;
      if (eventB === undefined) await sleep(SYNC_POLL_MS);
    }
    expect(eventB, 'lời mời chưa tới lịch của B').toBeDefined();
    imported = { calendarId: calendarB, id: eventB! };

    for (let run = 0; run < 5; run += 1) {
      // SPEC-8/R-12: RsvpService ghi và tự đọc lại; ở đây đọc lại thêm một lần từ Google.
      expect(await rsvp.respond(b, eventB!, 'accepted')).toMatchObject({ myResponse: 'accepted' });
      const readBack = await client.getEvent(ref(), calendarB, eventB!, { timeZone: COMPANY_TZ });
      expect(readBack.attendees?.find((row) => row.email.toLowerCase() === calendarB.toLowerCase())?.responseStatus).toBe('accepted');
    }
  });
});
