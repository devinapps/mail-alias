import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { Matches } from 'class-validator';
import { Roles } from '../common/guards/roles.guard';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { CalendarReadService, type EventDetail, type EventSummary } from './calendar-read.service';
import { CalendarWriteService, type CreateEventResult } from './calendar-write.service';
import { CreateEventDto } from './dto/event.dto';

// DSN-2/API-01: from, to bắt buộc dạng YYYY-MM-DD (thiếu, sai hay query lạ là 400 từ ValidationPipe); ngày có thật và khoảng do dịch vụ kiểm.
export class CalendarEventsQueryDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to!: string;
}

// DSN-2/CMP-01, RZ-02. SPEC-8/R-02: SessionGuard toàn cục (401 không phiên) và @Roles('alias') (admin 403) trước mọi lời gọi Google.
@Roles('alias')
@Controller('api/calendar')
export class CalendarController {
  constructor(
    private readonly reads: CalendarReadService,
    private readonly writes: CalendarWriteService,
  ) {}

  @Get('events')
  events(@Req() request: object, @Query() { from, to }: CalendarEventsQueryDto): Promise<{ timeZone: string; events: EventSummary[] }> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.reads.events(session.accountId, from, to);
  }

  @Get('events/:id')
  event(@Req() request: object, @Param('id') id: string): Promise<EventDetail> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.reads.detail(session.accountId, id);
  }

  // DSN-2/API-03.
  @Post('events')
  create(@Req() request: object, @Body() body: CreateEventDto): Promise<CreateEventResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.writes.create(session.accountId, body);
  }
}
