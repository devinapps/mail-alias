import { Body, Controller, Inject, Optional, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { Type } from 'class-transformer';
import { IsArray, IsEmail, IsIn, IsOptional, IsString, Matches, ValidateNested, validateSync } from 'class-validator';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { PG_POOL } from '../db/db.module';
import { CalendarClient } from '../google/calendar.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { getSession, unauthorized } from '../common/guards/session.guard';
import { CalendarReadService, type EventDetail, type EventSummary } from './calendar-read.service';
import { CalendarWriteService, type CancelEventResult, type CreateEventResult, type ResendResult, type ShareFilesResult, type UpdateEventResult } from './calendar-write.service';
import { AliasCalendarRepository } from './alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from './alias-calendar/alias-calendar.service';
import { CreateEventDto, EventAttachmentRefDto } from './dto/event.dto';
import { InvitationTargetService, type InvitationTarget } from './invitation-target.service';
import { InvitationSyncService } from './sync/invitation-sync.service';
import { MeetService, type MeetResult } from './meet.service';
import { RsvpService, type RsvpResponse, type RsvpResult } from './rsvp.service';

// DSN-2/API-01: from, to bắt buộc dạng YYYY-MM-DD (thiếu, sai hay query lạ là 400 từ ValidationPipe); ngày có thật và khoảng do dịch vụ kiểm.
export class CalendarEventsQueryDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to!: string;
}

const TIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/;

// DSN-2/API-04, API-05: scope=this|all; occurrence (API-05) là mốc bắt đầu gốc của lần lặp khi id là sự kiện gốc.
export class CalendarScopeQueryDto {
  @IsIn(['this', 'all'])
  scope!: 'this' | 'all';

  @IsOptional()
  @Matches(TIME)
  occurrence?: string;
}

// SPEC-8/R-03, DSN-2/RZ-03: PATCH chỉ nhận danh sách trường cố định; trường khác (organizer, câu trả lời của khách...) bị bỏ, không 400.
export class UpdateEventDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @Matches(TIME)
  start?: string;

  @IsOptional()
  @Matches(TIME)
  end?: string;

  @IsOptional()
  @IsArray()
  @IsEmail({}, { each: true })
  guests?: string[];

  @IsOptional()
  @IsString()
  location?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  // SPEC-8/R-29: thay toàn bộ danh sách tệp; chỉ nhận với scope=all.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EventAttachmentRefDto)
  attachments?: EventAttachmentRefDto[];
}

// DSN-2/API-06: fixtures/calendar-rsvp.request.json.
export class RsvpDto {
  @IsIn(['accepted', 'tentative', 'declined'])
  response!: RsvpResponse;
}

// DSN-2/API-10: fixtures/calendar-invitation-target.request.json.
export class InvitationTargetQueryDto {
  @IsString()
  messageId!: string;
}

const UPDATE_FIELDS = ['title', 'start', 'end', 'guests', 'location', 'description', 'attachments'] as const;

function pickUpdate(body: unknown, scope: 'this' | 'all'): UpdateEventDto {
  const source = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  // SPEC-8/R-29, DSN-2/API-04: sửa "Lần này" không đổi tệp.
  if (scope === 'this' && 'attachments' in source) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
  const picked = Object.fromEntries(UPDATE_FIELDS.filter((key) => key in source).map((key) => [key, source[key]]));
  const dto = plainToInstance(UpdateEventDto, picked);
  if (validateSync(dto).length > 0) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return dto;
}

// DSN-2/CMP-01, RZ-02. SPEC-8/R-02: SessionGuard toàn cục (401 không phiên) và @Roles('alias') (admin 403) trước mọi lời gọi Google.
@Roles('alias')
@Controller('api/calendar')
export class CalendarController {
  constructor(
    private readonly reads: CalendarReadService,
    private readonly writes: CalendarWriteService,
    @Inject(PG_POOL) pool: Pool,
    @Inject(CONFIG) config: { company: { timezone: string } },
    @Optional() @Inject(CalendarClient) client?: CalendarClient,
    @Optional() @Inject(GmailMailClient) gmail?: GmailMailClient,
    @Optional() @Inject(InvitationSyncService) sync?: InvitationSyncService,
    @Optional() @Inject(AliasCalendarRepository) repository?: AliasCalendarRepository,
    @Optional() @Inject(AliasCalendarService) calendars?: AliasCalendarService,
  ) {
    // RsvpService dựng tại đây (như TK-10 dựng ResendService trong dịch vụ) để không đổi calendar.module.ts.
    this.rsvps = new RsvpService(pool, reads, config, client, gmail);
    this.meets = new MeetService(reads, config.company.timezone, client);
    // PLAN-9/TK-17: không có Google thì undefined (API trả 503).
    this.invitations =
      sync && repository && calendars && client && gmail ? new InvitationTargetService(pool, config.company.timezone, sync, repository, calendars, client, gmail) : undefined;
  }

  readonly invitations: InvitationTargetService | undefined;

  readonly rsvps: RsvpService;
  readonly meets: MeetService;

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

  // DSN-2/API-04. Thân nhận dạng thô (ValidationPipe bỏ qua) để bỏ trường lạ thay vì từ chối.
  @Patch('events/:id')
  update(@Req() request: object, @Param('id') id: string, @Query() { scope }: CalendarScopeQueryDto, @Body() body: unknown): Promise<UpdateEventResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.writes.update(session.accountId, id, scope, pickUpdate(body, scope));
  }

  // DSN-2/API-05. Hộp xác nhận ở web; API gửi hủy rồi xóa.
  @Delete('events/:id')
  cancel(@Req() request: object, @Param('id') id: string, @Query() { scope, occurrence }: CalendarScopeQueryDto): Promise<CancelEventResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.writes.cancel(session.accountId, id, scope, occurrence);
  }

  // DSN-2/API-06. SPEC-8/R-12: chỉ khách không phải người tổ chức; câu trả lời đọc lại trước khi báo.
  @Post('events/:id/rsvp')
  @HttpCode(200)
  rsvp(@Req() request: object, @Param('id') id: string, @Body() { response }: RsvpDto): Promise<RsvpResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.rsvps.respond(session.accountId, id, response);
  }

  // DSN-2/API-07: gửi lại thư chờ; 409 khi đang gửi lại, 404 khi không có thư chờ. Thư trả lời (kind reply) do RsvpService dựng lại.
  @Post('events/:id/resend')
  @HttpCode(200)
  async resend(@Req() request: object, @Param('id') id: string): Promise<ResendResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return (await this.rsvps.resend(session.accountId, id)) ?? this.writes.resend(session.accountId, id);
  }

  // DSN-2/API-12. SPEC-8/R-29: cấp lại quyền xem mọi tệp của sự kiện cho khách hiện tại; chỉ người tổ chức.
  @Post('events/:id/share-files')
  @HttpCode(200)
  shareFiles(@Req() request: object, @Param('id') id: string): Promise<ShareFilesResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.writes.shareFiles(session.accountId, id);
  }

  // DSN-2/API-08. SPEC-8/R-20: thêm Meet, trả link sau khi đọc lại.
  @Put('events/:id/meet')
  addMeet(@Req() request: object, @Param('id') id: string): Promise<MeetResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.meets.add(session.accountId, id);
  }

  // DSN-2/API-08. SPEC-8/R-20: gỡ Meet; hộp xác nhận và lời nhắc gửi cập nhật ở web.
  @Delete('events/:id/meet')
  removeMeet(@Req() request: object, @Param('id') id: string): Promise<MeetResult> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    return this.meets.remove(session.accountId, id);
  }

  // DSN-2/API-10. SPEC-8/R-25: link trên thẻ lời mời.
  @Get('invitation-target')
  invitationTarget(@Req() request: object, @Query() { messageId }: InvitationTargetQueryDto): Promise<InvitationTarget> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    if (this.invitations === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return this.invitations.target(session.accountId, messageId);
  }
}
