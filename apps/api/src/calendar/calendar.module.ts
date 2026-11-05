import { Global, Module } from '@nestjs/common';
import { CONFIG } from '../common/config/config.module';
import { CalendarClient } from '../google/calendar.client';
import { GoogleAuthService } from '../google/google-auth.service';
import { AliasCalendarRepository } from './alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from './alias-calendar/alias-calendar.service';
import { CalendarController } from './calendar.controller';
import { CalendarReadService } from './calendar-read.service';
import { CalendarWriteService } from './calendar-write.service';

// PLAN-9/TK-03, DSN-2/CMP-02, CMP-06: client Calendar, kho alias_calendar và AliasCalendarService. Toàn cục để WorkspacePreparerModule
// (bước cấp phát `calendar`, DSN-1/RZ-25) lấy được AliasCalendarService. Không có GoogleAuthService (test thay Google bằng bản giả không cấp nó)
// thì client và service là undefined, và WorkspacePreparerModule dùng bản hoãn.
// PLAN-9/TK-04, DSN-2/CMP-01: controller /api/calendar và dịch vụ đọc (API-01, API-02).
@Global()
@Module({
  controllers: [CalendarController],
  providers: [
    AliasCalendarRepository,
    CalendarReadService,
    CalendarWriteService,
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
  ],
  exports: [CalendarClient, AliasCalendarRepository, AliasCalendarService],
})
export class CalendarModule {}
