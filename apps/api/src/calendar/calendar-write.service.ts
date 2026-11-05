import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { CalendarApiError, CalendarClient, type CalendarEvent, type CalendarEventInput, type CalendarRef } from '../google/calendar.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { AliasCalendarRepository } from './alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from './alias-calendar/alias-calendar.service';
import { CalendarReadService, type EventSummary } from './calendar-read.service';
import type { CreateEventDto } from './dto/event.dto';
import { EventGuestRepository } from './event-guest.repository';
import type { OutgoingTime } from './ical/ical-writer';
import { CalendarMailer, SendAsMissingError } from './mailer/calendar-mailer';
import { meetLink } from './meet-link';

export interface CreateEventResult {
  event: EventSummary;
  outcome: 'sent' | 'partial' | 'no_guests';
  message?: string;
}

const PARTIAL_MESSAGE = 'Đã lưu, nhưng gửi lời mời lỗi';

const invalid = (message: string): AppError => new AppError('INVALID_EVENT', 422, { message });

// SPEC-8/R-05, DSN-2/RZ-05: tiêu đề sau trim không rỗng, start và end có mặt, end ≥ start (end = start hợp lệ).
function validate(input: CreateEventDto): { title: string; start: string; end: string } {
  const title = input.title?.trim() ?? '';
  if (title === '') throw invalid('Thiếu tiêu đề');
  if (!input.start) throw invalid('Thiếu giờ bắt đầu');
  if (!input.end) throw invalid('Thiếu giờ kết thúc');
  const isDate = (value: string) => value.length === 10;
  if (isDate(input.start) !== input.allDay || isDate(input.end) !== input.allDay) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  const before = input.allDay ? input.end < input.start : Date.parse(input.end) < Date.parse(input.start);
  if (before) throw invalid('Giờ kết thúc trước giờ bắt đầu');
  return { title, start: input.start, end: input.end };
}

// DSN-2/RZ-20: 429 hoặc 403 rateLimitExceeded của Google.
const rateLimited = (error: unknown): boolean =>
  error instanceof CalendarApiError && (error.status === 429 || (error.status === 403 && /rateLimitExceeded/i.test(error.reason)));

function linkOf(event: CalendarEvent): string | null {
  const video = event.conferenceData?.entryPoints?.find((point) => point.entryPointType === 'video')?.uri;
  for (const uri of [video, event.hangoutLink]) {
    const link = uri === undefined ? null : meetLink(uri);
    if (link !== null) return link;
  }
  return null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// DSN-2/CMP-01: tạo sự kiện (API-03). Client, AliasCalendarService và Gmail vắng khi chưa nối Google (test thay bằng bản giả).
@Injectable()
export class CalendarWriteService {
  // DSN-2/RZ-20: đọc lại link Meet tới khi có hoặc hết 10 giây.
  meetWaitMs = 10_000;
  meetPollMs = 500;
  private mailer?: CalendarMailer;
  private readonly guests: EventGuestRepository;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(AliasCalendarRepository) private readonly repository: AliasCalendarRepository,
    @Inject(CalendarReadService) private readonly reads: CalendarReadService,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Optional() @Inject(AliasCalendarService) private readonly calendars?: AliasCalendarService,
    @Optional() @Inject(CalendarClient) private readonly client?: CalendarClient,
    @Optional() @Inject(GmailMailClient) gmail?: GmailMailClient,
  ) {
    this.mailer = gmail === undefined ? undefined : new CalendarMailer(gmail);
    this.guests = new EventGuestRepository(pool);
  }

  async create(accountId: string, input: CreateEventDto): Promise<CreateEventResult> {
    const { title, start, end } = validate(input);
    const owner = await this.repository.owner(accountId);
    if (owner === null || this.calendars === undefined || this.client === undefined || this.mailer === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const { client, mailer } = this;
    const ref: CalendarRef = { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress };
    const guests = [...new Set(input.guests.map((guest) => guest.trim().toLowerCase()))];

    // SPEC-8/R-06: alias không có send-as thì chặn trước mọi ghi Google.
    if (guests.length > 0) {
      await mailer.assertCanSend(ref, owner.address).catch((error: unknown) => {
        throw error instanceof SendAsMissingError ? new AppError('NO_SEND_AS', 409, error.details) : error;
      });
    }

    const { calendarId } = await this.calendars.ensure(accountId);
    const timeZone = this.config.company.timezone;
    const time = (value: string) => (input.allDay ? { date: value } : { dateTime: value });
    const id = randomBytes(16).toString('hex');
    const body: CalendarEventInput = {
      id,
      summary: title,
      start: time(start),
      end: time(end),
      ...(input.location ? { location: input.location } : {}),
      ...(input.description ? { description: input.description } : {}),
      // SPEC-8/R-13.
      ...(input.recurrence ? { recurrence: [input.recurrence] } : {}),
      // SPEC-8/R-04, DSN-2/DM-07: Google ghi lịch làm organizer, app giữ địa chỉ alias ở đây. DSN-2/RZ-20: số lần đã gỡ Meet.
      extendedProperties: { private: { organizer: owner.address, ...(input.addMeet ? { meetRemovals: '0' } : {}) } },
      // SPEC-8/R-20, DSN-2/RZ-20: requestId ổn định = hash(event id + số lần đã gỡ Meet).
      ...(input.addMeet ? { conferenceData: { createRequest: { requestId: createHash('sha256').update(`${id}:0`).digest('hex'), conferenceSolutionKey: { type: 'hangoutsMeet' } } } } : {}),
    };
    let created: CalendarEvent;
    try {
      // SPEC-8/R-06, R-14: client gửi sendUpdates=none và timeZone công ty.
      created = await client.insertEvent(ref, calendarId, body, { timeZone });
    } catch (error) {
      // SPEC-8/R-20: Google giới hạn tạo Meet; không sự kiện nào được giữ.
      if (input.addMeet && rateLimited(error)) throw new AppError('MEET_RATE_LIMITED', 429, { message: 'Chờ một phút rồi thử lại' });
      throw error;
    }

    let link: string | null = null;
    if (input.addMeet) {
      link = await this.readMeet(ref, calendarId, created);
      if (link === null) {
        // SPEC-8/R-20: không link thì xóa sự kiện vừa tạo, không gửi thư.
        await client.deleteEvent(ref, calendarId, id);
        throw new AppError('MEET_NO_LINK', 502, { message: 'Không tạo được link Meet, chưa gửi lời mời. Thử lại?' });
      }
    }

    const iCalUID = created.iCalUID ?? `${id}@google.com`;
    await this.guests.add(accountId, iCalUID, guests);
    const detail = await this.reads.detail(accountId, id);
    const event: EventSummary = {
      id: detail.id,
      title: detail.title,
      start: detail.start,
      end: detail.end,
      allDay: detail.allDay,
      hasMeet: detail.hasMeet,
      fromSpam: detail.fromSpam,
      isOrganizer: detail.isOrganizer,
    };
    if (guests.length === 0) return { event, outcome: 'no_guests' };

    const instant = (value: string): OutgoingTime => (input.allDay ? { allDay: true, date: value } : { allDay: false, instant: new Date(value).toISOString() });
    // SPEC-8/R-20: link Meet đúng một lần trong mô tả của lời mời.
    const description = [input.description, link].filter((part): part is string => !!part).join('\n\n');
    let sent: string[];
    try {
      // SPEC-8/R-04, R-06, R-07: gửi từ alias tới từng khách theo danh sách app giữ.
      sent = await mailer.send({
        ref,
        alias: { address: owner.address, displayName: await this.displayName(accountId) },
        calendarId,
        guests,
        message: {
          method: 'REQUEST',
          organizer: owner.address,
          event: { uid: iCalUID, sequence: 0, summary: title, description: description || null, location: input.location ?? null, start: instant(start), end: instant(end), attendees: guests.map((email) => ({ email })) },
        },
      });
    } catch {
      // SPEC-8/R-18: đã lưu mà thư lỗi là kết quả một phần (bảng gửi lại thuộc PLAN-9/TK-10).
      return { event, outcome: 'partial', message: PARTIAL_MESSAGE };
    }
    return { event, outcome: sent.length === 0 ? 'no_guests' : 'sent' };
  }

  // SPEC-8/R-20: đọc lại tới khi có link hoặc hết thời gian chờ; còn pending thì null.
  private async readMeet(ref: CalendarRef, calendarId: string, created: CalendarEvent): Promise<string | null> {
    const deadline = Date.now() + this.meetWaitMs;
    let link = linkOf(created);
    while (link === null && Date.now() < deadline) {
      await sleep(this.meetPollMs);
      link = linkOf(await this.client!.getEvent(ref, calendarId, created.id));
    }
    return link;
  }

  private async displayName(accountId: string): Promise<string> {
    const result = await this.pool.query<{ display_name: string }>('SELECT display_name FROM account WHERE id = $1', [accountId]);
    return result.rows[0]?.display_name ?? '';
  }
}
