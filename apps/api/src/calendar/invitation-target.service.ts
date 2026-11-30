import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { CalendarClient } from '../google/calendar.client';
import type { GmailMailClient } from '../google/gmail-mail.client';
import type { GmailMailboxRef, GmailMessage } from '../google/gmail-mail.types';
import { GOOGLE_FLOW } from '../google/google-flow';
import { MAIL_OBJECT, MailOwnershipLookup } from '../mail/mail-ownership.lookup';
import type { AliasCalendarRepository } from './alias-calendar/alias-calendar.repository';
import type { AliasCalendarService } from './alias-calendar/alias-calendar.service';
import { readInvitations, type InvitationEvent } from './ical/ical-reader';
import type { InvitationSyncService } from './sync/invitation-sync.service';
import { syncDenied } from './sync/sync.controller';

// DSN-2/API-10: fixtures/calendar-invitation-target.response.json, fixtures/calendar-invitation-target.missing.response.json.
export type InvitationTarget = { eventId: string } | { date: string; notOnCalendar: true };

// Chờ lượt đồng bộ đang chạy của alias tối đa chừng này rồi bỏ (lỗi lock_timeout thành 503).
const SYNC_WAIT = '60s';

// Ngày YYYY-MM-DD của thời điểm `ms` theo múi giờ `timeZone`.
const dayIn = (timeZone: string, ms: number): string => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

const header = (message: GmailMessage, name: string): string =>
  message.payload?.headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.value ?? '';

// Đọc lời mời của một thư Gmail; dữ liệu lịch không đọc được → null.
// `getAttachment` cho phép người gọi dùng chung byte đã tải trong cùng request (SPEC-8/N-04).
export async function readMessageInvitation(
  gmail: GmailMailClient,
  ref: GmailMailboxRef,
  message: GmailMessage,
  timeZone: string,
  getAttachment: (attachmentId: string) => Promise<Buffer> = (attachmentId) => gmail.getAttachment(ref, message.id, attachmentId),
): Promise<InvitationEvent | null> {
  const load = async (attachmentId: string) => (await getAttachment(attachmentId)).toString('base64url');
  const events = await readInvitations(message.payload ?? {}, load, timeZone).catch(() => null);
  return events?.[0] ?? null;
}

// DSN-2/RZ-25, CMP-10. SPEC-8/R-25: bấm link trên thẻ lời mời → đồng bộ trước rồi mở đúng sự kiện; vẫn không thấy thì ngày của lời mời.
export class InvitationTargetService {
  private readonly ownership: MailOwnershipLookup;

  constructor(
    private readonly pool: Pool,
    private readonly timeZone: string,
    private readonly sync: InvitationSyncService,
    private readonly repository: AliasCalendarRepository,
    private readonly calendars: AliasCalendarService,
    private readonly client: CalendarClient,
    private readonly gmail: GmailMailClient,
  ) {
    this.ownership = new MailOwnershipLookup(pool);
  }

  async target(accountId: string, messageId: string): Promise<InvitationTarget> {
    // DSN-2/API-10: thư không thuộc alias → 404 trước mọi lời gọi Google (cùng tra sở hữu của chi tiết thư, DSN-1/RZ-48).
    if (!(await this.ownership.owns(MAIL_OBJECT.message, accountId, messageId))) throw aliasObjectNotFound();
    await this.syncWaiting(accountId);
    const owner = await this.repository.owner(accountId);
    if (owner === null) throw aliasObjectNotFound();
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress };
    const message = await this.gmail.getMessageFull(ref, messageId);
    const invitation = await readMessageInvitation(this.gmail, ref, message, this.timeZone);
    if (invitation !== null) {
      const { calendarId } = await this.calendars.ensure(accountId);
      const found = (await this.client.listEvents(ref, calendarId, { iCalUID: invitation.uid, singleEvents: false })).items[0];
      if (found !== undefined) return { eventId: found.id };
      const start = invitation.start;
      return { date: start.allDay ? start.date : dayIn(this.timeZone, Date.parse(start.instant)), notOnCalendar: true };
    }
    // SPEC-8/R-25: dữ liệu lịch không đọc được → ngày theo header Date của thư, múi giờ công ty.
    const sent = Date.parse(header(message, 'Date'));
    return { date: dayIn(this.timeZone, Number.isNaN(sent) ? Number(message.internalDate) : sent), notOnCalendar: true };
  }

  // SPEC-8/R-19, DSN-2/RZ-19: cùng khóa advisory của lượt đồng bộ; lượt đang chạy thì chờ nó xong (có hạn) rồi chạy một lượt.
  private async syncWaiting(accountId: string): Promise<void> {
    const connection = await this.pool.connect();
    try {
      await connection.query(`SET lock_timeout = '${SYNC_WAIT}'`);
      try {
        await connection.query("SELECT pg_advisory_lock(hashtext('calsync:' || $1))", [accountId]);
      } catch {
        throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
      }
      try {
        // DSN-2/RZ-11: Google từ chối quyền → cùng 502 như DSN-2/API-09.
        await this.sync.syncAlias(accountId).catch((error: unknown) => {
          throw syncDenied(error);
        });
      } finally {
        await connection.query("SELECT pg_advisory_unlock(hashtext('calsync:' || $1))", [accountId]);
      }
    } finally {
      await connection.query('RESET lock_timeout').catch(() => undefined);
      connection.release();
    }
  }
}
