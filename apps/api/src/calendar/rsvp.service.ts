import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { CalendarClient, type CalendarAttendee, type CalendarEvent } from '../google/calendar.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { CalendarReadService, type OwnEvent } from './calendar-read.service';
import type { OutgoingTime, ReplyPartstat } from './ical/ical-writer';
import { CalendarMailer, SendAsMissingError } from './mailer/calendar-mailer';
import { PendingEmailRepository, type PendingEmail } from './mailer/pending-email.repository';
import { ResendService, type ResendOutcome } from './mailer/resend.service';

export type RsvpResponse = 'accepted' | 'tentative' | 'declined';

export interface RsvpResult {
  myResponse: RsvpResponse;
  outcome: 'sent' | 'partial';
  message?: string;
}

const PARTIAL_MESSAGE = 'Đã lưu, nhưng gửi lời mời lỗi';
const PARTSTAT: Record<RsvpResponse, ReplyPartstat> = { accepted: 'ACCEPTED', tentative: 'TENTATIVE', declined: 'DECLINED' };

// DSN-2/DM-07: người tổ chức là địa chỉ alias ghi lúc tạo, hoặc organizer của lời mời đã nhận.
const organizerOf = (event: CalendarEvent): string => (event.extendedProperties?.private?.organizer ?? event.organizer?.email ?? '').toLowerCase();

const outgoing = (time: CalendarEvent['start']): OutgoingTime =>
  time?.date !== undefined ? { allDay: true, date: time.date } : { allDay: false, instant: new Date(time?.dateTime ?? '').toISOString() };

// DSN-2/DM-14: câu trả lời của alias nằm ở dòng attendee mang calendar_id.
const ownRow = (event: CalendarEvent, calendarId: string): CalendarAttendee | undefined =>
  event.attendees?.find((attendee) => attendee.email.toLowerCase() === calendarId.toLowerCase());

// DSN-2/API-06, RZ-12: alias trả lời lời mời mà nó là khách. Client và Gmail vắng khi chưa nối Google (test thay bằng bản giả).
@Injectable()
export class RsvpService {
  private mailer?: CalendarMailer;
  private readonly pending: PendingEmailRepository;
  private readonly resender: ResendService;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(CalendarReadService) private readonly reads: CalendarReadService,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Optional() @Inject(CalendarClient) private readonly client?: CalendarClient,
    @Optional() @Inject(GmailMailClient) gmail?: GmailMailClient,
  ) {
    this.mailer = gmail === undefined ? undefined : new CalendarMailer(gmail, this.config.company.timezone);
    this.pending = new PendingEmailRepository(pool);
    this.resender = new ResendService(this.pending);
  }

  async respond(accountId: string, eventId: string, response: RsvpResponse): Promise<RsvpResult> {
    // SPEC-8/R-22: đã hủy hay không thuộc alias là 404.
    const own = await this.reads.loadOwnEvent(accountId, eventId);
    const { event, calendarId, ref, address } = own;
    const organizer = organizerOf(event);
    // SPEC-8/R-12, P-04: chỉ khách (theo event_guest) không phải người tổ chức; 403 trước mọi ghi Google hay thư.
    if (organizer === address.toLowerCase() || !(await this.isGuest(accountId, event, address))) throw new AppError('NOT_A_GUEST', 403);
    if (this.client === undefined || this.mailer === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const { client, mailer } = this;
    // SPEC-8/R-06: không send-as thì không ghi Google.
    await mailer.assertCanSend(ref, address).catch((error: unknown) => {
      throw error instanceof SendAsMissingError ? new AppError('NO_SEND_AS', 409, error.details) : error;
    });

    // SPEC-8/R-12, DSN-2/RZ-12: đổi đúng dòng mang calendar_id, gửi lại đủ danh sách để câu trả lời của khách khác giữ nguyên.
    const rows = event.attendees ?? [];
    const attendees = ownRow(event, calendarId)
      ? rows.map((row) => (row.email.toLowerCase() === calendarId.toLowerCase() ? { ...row, responseStatus: response } : row))
      : [...rows, { email: calendarId, responseStatus: response }];
    const timeZone = this.config.company.timezone;
    await client.patchEvent(ref, calendarId, event.id, { attendees }, { timeZone });
    // SPEC-8/R-12: đọc lại trước khi báo thành công (DSN-2/RSK-02).
    const readBack = await client.getEvent(ref, calendarId, event.id, { timeZone });
    if (ownRow(readBack, calendarId)?.responseStatus !== response) throw new AppError('RSVP_NOT_RECORDED', 502, { message: 'Không ghi được câu trả lời' });

    if (!(await this.sendReply(accountId, own, readBack, organizer, [organizer], response))) {
      // SPEC-8/R-18, DSN-2/RZ-18: câu trả lời đã lưu mà thư lỗi là kết quả một phần; người tổ chức được chụp lại để gửi lại.
      await this.pending.add(accountId, event.id, 'reply', [organizer]);
      return { myResponse: response, outcome: 'partial', message: PARTIAL_MESSAGE };
    }
    return { myResponse: response, outcome: 'sent' };
  }

  // DSN-2/API-07: gửi lại thư trả lời chờ, dựng REPLY từ câu trả lời đang lưu trên sự kiện. null khi sự kiện không có dòng chờ kind reply
  // (alias là khách thì mọi thư chờ của sự kiện đều là reply; còn lại thuộc CalendarWriteService).
  async resend(accountId: string, eventId: string): Promise<{ outcome: ResendOutcome; message?: string } | null> {
    if (!(await this.pending.list(accountId, eventId)).some((row) => row.kind === 'reply')) return null;
    const outcome = await this.resender.resend(accountId, eventId, async (row: PendingEmail) => {
      const own = await this.reads.loadOwnEvent(accountId, row.eventId);
      const response = ownRow(own.event, own.calendarId)?.responseStatus;
      if (response !== 'accepted' && response !== 'tentative' && response !== 'declined') return false;
      return this.sendReply(accountId, own, own.event, organizerOf(own.event), row.recipients, response);
    });
    // SPEC-8/R-18: vẫn lỗi thì giữ câu kết quả một phần.
    return outcome === 'partial' ? { outcome, message: PARTIAL_MESSAGE } : { outcome };
  }

  // SPEC-8/R-12: thư REPLY từ alias chỉ nêu alias và câu trả lời. Trả false khi gửi lỗi.
  private async sendReply(accountId: string, own: OwnEvent, event: CalendarEvent, organizer: string, to: string[], response: RsvpResponse): Promise<boolean> {
    const { ref, calendarId, address } = own;
    try {
      await this.mailer!.send({
        ref,
        alias: { address, displayName: await this.displayName(accountId) },
        calendarId,
        guests: to,
        message: {
          method: 'REPLY',
          organizer,
          event: {
            uid: event.iCalUID ?? `${event.id}@google.com`,
            sequence: event.sequence ?? 0,
            summary: event.summary ?? '',
            start: outgoing(event.start),
            end: outgoing(event.end),
            attendees: [],
            // SPEC-8/R-13: trả lời một lần lặp mang RECURRENCE-ID.
            ...(event.originalStartTime === undefined ? {} : { recurrenceId: outgoing(event.originalStartTime) }),
          },
          reply: { attendee: address, partstat: PARTSTAT[response] },
        },
      });
      return true;
    } catch {
      return false;
    }
  }

  // DSN-2/DM-08: khách theo danh sách app giữ.
  private async isGuest(accountId: string, event: CalendarEvent, address: string): Promise<boolean> {
    const result = await this.pool.query('SELECT 1 FROM event_guest WHERE account_id = $1 AND ical_uid = $2 AND address = $3', [
      accountId,
      event.iCalUID ?? `${event.id}@google.com`,
      address.toLowerCase(),
    ]);
    return (result.rowCount ?? 0) > 0;
  }

  private async displayName(accountId: string): Promise<string> {
    const result = await this.pool.query<{ display_name: string }>('SELECT display_name FROM account WHERE id = $1', [accountId]);
    return result.rows[0]?.display_name ?? '';
  }
}
