import { Global, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import { CalendarClient } from '../google/calendar.client';
import { GoogleAuthService } from '../google/google-auth.service';
import { AliasCalendarRepository } from './alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from './alias-calendar/alias-calendar.service';
import { CalendarController } from './calendar.controller';
import { CalendarReadService } from './calendar-read.service';
import { CalendarWriteService } from './calendar-write.service';
import { EventFilesService } from './event-files.service';
import { InvitationSyncService } from './sync/invitation-sync.service';
import { SyncController } from './sync/sync.controller';

// PLAN-9/TK-03, DSN-2/CMP-02, CMP-06: client Calendar, kho alias_calendar và AliasCalendarService. Toàn cục để WorkspacePreparerModule
// (bước cấp phát `calendar`, DSN-1/RZ-25) lấy được AliasCalendarService. Không có GoogleAuthService (test thay Google bằng bản giả không cấp nó)
// thì client và service là undefined, và WorkspacePreparerModule dùng bản hoãn.
// PLAN-9/TK-04, DSN-2/CMP-01: controller /api/calendar và dịch vụ đọc (API-01, API-02).
@Global()
@Module({
  controllers: [CalendarController, SyncController],
  providers: [
    AliasCalendarRepository,
    CalendarReadService,
    CalendarWriteService,
    // PLAN-9/TK-40, DSN-2/RZ-29: tệp Drive gắn vào sự kiện; DriveClient vắng khi không có Google.
    EventFilesService,
    {
      provide: CalendarClient,
      inject: [{ token: GoogleAuthService, optional: true }],
      useFactory: (auth?: GoogleAuthService): CalendarClient | undefined => (auth === undefined ? undefined : new CalendarClient(auth)),
    },
    {
      provide: AliasCalendarService,
      inject: [AliasCalendarRepository, { token: CalendarClient, optional: true }, CONFIG],
      useFactory: (repository: AliasCalendarRepository, client: CalendarClient | undefined, config: { company: { timezone: string } }): AliasCalendarService | undefined =>
        client === undefined ? undefined : new AliasCalendarService(repository, client, config),
    },
    // PLAN-9/TK-16, DSN-2/API-09: đồng bộ lời mời; không có Google thì undefined (API trả 503).
    {
      provide: InvitationSyncService,
      inject: [PG_POOL, AliasCalendarRepository, CONFIG, { token: AliasCalendarService, optional: true }, { token: CalendarClient, optional: true }, { token: GmailMailClient, optional: true }],
      useFactory: (pool: Pool, repository: AliasCalendarRepository, config: { company: { timezone: string } }, calendars?: AliasCalendarService, client?: CalendarClient, gmail?: GmailMailClient): InvitationSyncService | undefined =>
        calendars === undefined || client === undefined || gmail === undefined ? undefined : new InvitationSyncService(pool, repository, config, calendars, client, gmail),
    },
  ],
  exports: [CalendarClient, AliasCalendarRepository, AliasCalendarService, CalendarReadService],
})
export class CalendarModule {}
