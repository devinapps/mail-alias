import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../../common/config/config.module';
import { PG_POOL } from '../../db/db.module';
import { CalendarApiError, CalendarClient, type CalendarAttendee, type CalendarEvent, type CalendarEventTime, type CalendarRef } from '../../google/calendar.client';
import { GmailApiError, GmailMailClient, type GmailMessage } from '../../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { AliasCalendarRepository } from '../alias-calendar/alias-calendar.repository';
import { AliasCalendarOwnerMissingError, AliasCalendarService } from '../alias-calendar/alias-calendar.service';
import { EventGuestRepository } from '../event-guest.repository';
import { type EventTime, type InvitationEvent, readInvitations } from '../ical/ical-reader';
import { AppliedInvitationRepository } from './applied-invitation.repository';
import { searchInvitations } from './invitation-search';
import { matchingOccurrence } from './occurrence-apply';

// Tóm tắt một lượt đồng bộ (DSN-2/API-09).
export interface InvitationSyncSummary {
  created: number;
  updatedAnswers: number;
  cancelled: number;
  failed: number;
  fromSpam: number;
}

interface Target {
  ref: CalendarRef;
  calendarId: string;
  timeZone: string;
  accountId: string;
}

// SPEC-8/R-11: thư không bao giờ áp được: dữ liệu lịch không đọc được, hoặc cũ hơn SEQUENCE đang có.
class UnusableInvitationError extends Error {}

type Failure = 'temporary' | 'discarded' | 'stop';

// DSN-2/RZ-11: 5xx, 429, mạng (status 0) → lỗi tạm; 401, 403 → lỗi tạm và dừng lượt; 400, 404, 409 và 4xx khác → bỏ hẳn.
function failureOf(error: unknown): Failure | null {
  if (error instanceof UnusableInvitationError) return 'discarded';
  if (!(error instanceof CalendarApiError || error instanceof GmailApiError)) return null;
  if (error.status === 0 || error.status === 429 || error.status >= 500) return 'temporary';
  if (error.status === 401 || error.status === 403) return 'stop';
  return 'discarded';
}

const RESPONSE: Record<string, CalendarAttendee['responseStatus']> = { ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentative' };
const responseOf = (partstat: string): CalendarAttendee['responseStatus'] => RESPONSE[partstat] ?? 'needsAction';

// Giờ có múi giờ gửi dạng thời điểm UTC: client đóng timeZone công ty lên mọi mốc (DSN-2/IC-01), thời điểm tuyệt đối giữ đúng giờ.
const timeOf = (time: EventTime): CalendarEventTime => (time.allDay ? { date: time.date } : { dateTime: time.instant });

// DSN-2/CMP-03: đồng bộ lời mời của một alias, kể cả chuỗi lặp và một lần lặp (SPEC-8/R-13).
@Injectable()
export class InvitationSyncService {
  private readonly applied: AppliedInvitationRepository;
  private readonly guests: EventGuestRepository;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(AliasCalendarRepository) private readonly repository: AliasCalendarRepository,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Inject(AliasCalendarService) private readonly calendars: AliasCalendarService,
    @Inject(CalendarClient) private readonly client: CalendarClient,
    @Inject(GmailMailClient) private readonly gmail: GmailMailClient,
  ) {
    this.applied = new AppliedInvitationRepository(pool);
    this.guests = new EventGuestRepository(pool);
  }

  // SPEC-8/R-19, DSN-2/RZ-19: một lượt mỗi alias; khóa advisory của PostgreSQL đang bị giữ → null (API trả 409).
  async syncOnce(accountId: string): Promise<InvitationSyncSummary | null> {
    const connection = await this.pool.connect();
    try {
      const { rows } = await connection.query<{ locked: boolean }>("SELECT pg_try_advisory_lock(hashtext('calsync:' || $1)) AS locked", [accountId]);
      if (!rows[0]?.locked) return null;
      try {
        return await this.syncAlias(accountId);
      } finally {
        await connection.query("SELECT pg_advisory_unlock(hashtext('calsync:' || $1))", [accountId]);
      }
    } finally {
      connection.release();
    }
  }

  async syncAlias(accountId: string): Promise<InvitationSyncSummary> {
    const owner = await this.repository.owner(accountId);
    if (owner === null) throw new AliasCalendarOwnerMissingError();
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress };
    // SPEC-8/R-09: tìm (và từ chối alias rỗng) trước mọi lời gọi khác tới Google.
    const found = await searchInvitations(this.gmail, ref, owner.address);
    const summary: InvitationSyncSummary = { created: 0, updatedAnswers: 0, cancelled: 0, failed: 0, fromSpam: 0 };
    if (found.length === 0) return summary;
    const { calendarId, timeZone } = await this.calendars.ensure(accountId);
    const target: Target = { ref, calendarId, timeZone, accountId };
    const waiting: typeof found = [];
    for (const item of found) {
      // SPEC-8/R-10: bản ghi theo alias và thư; thư đã áp thì không import lại.
      if (await this.applied.isSettled(accountId, item.message.id)) continue;
      if (!(await this.attempt(target, item.message, item.fromSpam, summary))) waiting.push(item);
    }
    // SPEC-8/R-13: lần lặp tới trước chuỗi của nó trong cùng lượt → thử lại một lần sau khi mọi thư khác đã áp.
    for (const item of waiting) await this.attempt(target, item.message, item.fromSpam, summary);
    return summary;
  }

  // Trả false khi thư chờ chuỗi lặp chưa có (đã ghi lỗi tạm).
  private async attempt(target: Target, message: GmailMessage, fromSpam: boolean, summary: InvitationSyncSummary): Promise<boolean> {
    const accountId = target.accountId;
    // SPEC-8/R-11: mỗi thư trong try riêng; một thư lỗi không dừng lượt.
    try {
      return await this.applyMessage(target, message, fromSpam, summary);
    } catch (error) {
      const failure = failureOf(error);
      if (failure === null) throw error;
      await this.applied.markFailed(accountId, message.id, failure === 'discarded' ? 'discarded' : 'temporary');
      // SPEC-8/R-11: thư lỗi báo trong tóm tắt một lần, lượt sau không báo lại.
      if (await this.applied.markReported(accountId, message.id)) summary.failed += 1;
      // DSN-2/RZ-11: 401, 403 là lỗi quyền mức hub: dừng lượt, lỗi đi lên người gọi để phân loại.
      if (failure === 'stop') throw error;
      return true;
    }
  }

  private async applyMessage(target: Target, message: GmailMessage, fromSpam: boolean, summary: InvitationSyncSummary): Promise<boolean> {
    const load = async (attachmentId: string) => (await this.gmail.getAttachment(target.ref, message.id, attachmentId)).toString('base64url');
    const events = await readInvitations(message.payload ?? {}, load, this.config.company.timezone).catch((error: unknown) => {
      if (error instanceof CalendarApiError || error instanceof GmailApiError) throw error;
      // SPEC-8/R-11: dữ liệu lịch không đọc được → để riêng.
      throw new UnusableInvitationError('Dữ liệu lịch không đọc được');
    });
    // SPEC-8/R-13: chuỗi import kèm RRULE; lần lặp riêng (RECURRENCE-ID) áp sau chuỗi cùng thư, vào đúng lần đó.
    const ordered = [...events.filter((event) => event.recurrenceId === null), ...events.filter((event) => event.recurrenceId !== null)];
    for (const event of ordered) {
      if (event.recurrenceId !== null && event.method !== 'REPLY') {
        const outcome = await this.applyOccurrence(target, event);
        // SPEC-8/R-13: chuỗi chưa có → lỗi tạm, không đếm vào failed; lượt sau áp lại khi chuỗi đã nhập.
        if (outcome === 'noSeries') {
          await this.applied.markFailed(target.accountId, message.id, 'temporary');
          return false;
        }
        if (outcome === 'applied' && event.method === 'CANCEL') summary.cancelled += 1;
      } else if (event.method === 'REQUEST') {
        if (await this.importRequest(target, event, fromSpam)) summary.created += 1;
      } else if (event.method === 'REPLY') {
        if (await this.applyReply(target, event)) summary.updatedAnswers += 1;
      } else if (await this.cancel(target, event)) summary.cancelled += 1;
    }
    // SPEC-8/R-09: lời mời từ Spam vẫn áp và được đếm cho dòng tóm tắt.
    if (fromSpam && events.some((event) => event.method === 'REQUEST')) summary.fromSpam += 1;
    await this.applied.markApplied(target.accountId, message.id);
    return true;
  }

  private async byUid(target: Target, uid: string): Promise<CalendarEvent[]> {
    return (await this.client.listEvents(target.ref, target.calendarId, { iCalUID: uid, singleEvents: false })).items;
  }

  // SPEC-8/R-08: lời mời mới hay bản sửa → events.import (cùng iCalUID là cập nhật, DSN-2/DM-09); trả true khi sự kiện mới.
  private async importRequest(target: Target, event: InvitationEvent, fromSpam: boolean): Promise<boolean> {
    const existing = (await this.byUid(target, event.uid))[0];
    // SPEC-8/R-11: lời mời cũ hơn SEQUENCE đang có không bao giờ áp được.
    if (existing !== undefined && (existing.sequence ?? 0) > event.sequence) throw new UnusableInvitationError('Lời mời cũ hơn bản đang có');
    const own = existing?.attendees?.find((attendee) => attendee.email === target.calendarId);
    const attendees: CalendarAttendee[] = [
      ...event.attendees.map((attendee) => ({ email: attendee.email, responseStatus: responseOf(attendee.partstat), ...(attendee.name ? { displayName: attendee.name } : {}) })),
      // DSN-2/RZ-08: lịch alias là một attendee (SRC-1#L409); import không gửi thư cho nó.
      { email: target.calendarId, responseStatus: own?.responseStatus ?? 'needsAction' },
    ];
    await this.client.importEvent(
      target.ref,
      target.calendarId,
      {
        iCalUID: event.uid,
        sequence: event.sequence,
        summary: event.summary,
        ...(event.description === null ? {} : { description: event.description }),
        ...(event.location === null ? {} : { location: event.location }),
        // SPEC-8/R-27: tệp theo lần cập nhật mới nhất của lời mời (mảng rỗng xoá tệp cũ).
        attachments: event.attachments.map(({ title, mimeType, fileUrl }) => ({ fileUrl, title, ...(mimeType === null ? {} : { mimeType }) })),
        start: timeOf(event.start),
        end: timeOf(event.end),
        // SPEC-8/R-13: chuỗi lặp giữ RRULE để hiện ở mọi ngày diễn ra.
        ...(event.recurrence.length === 0 ? {} : { recurrence: event.recurrence }),
        organizer: { email: event.organizer.email, ...(event.organizer.name ? { displayName: event.organizer.name } : {}) },
        attendees,
        // DSN-2/DM-12: đánh dấu lời mời tìm thấy trong Spam.
        ...(fromSpam ? { extendedProperties: { private: { fromSpam: '1' } } } : {}),
      },
      { timeZone: target.timeZone },
    );
    // DSN-2/DM-08: ATTENDEE của lời mời vào danh sách khách app giữ.
    await this.guests.add(target.accountId, event.uid, event.attendees.map((attendee) => attendee.email));
    return existing === undefined;
  }

  // SPEC-8/R-08: phản hồi có đúng một ATTENDEE là khách của sự kiện → chỉ đổi câu trả lời đó; ngược lại bỏ qua.
  private async applyReply(target: Target, event: InvitationEvent): Promise<boolean> {
    if (event.attendees.length !== 1) return false;
    const [answer] = event.attendees as [InvitationEvent['attendees'][number]];
    if (!(await this.applied.guests(target.accountId, event.uid)).includes(answer.email)) return false;
    const existing = (await this.byUid(target, event.uid))[0];
    if (existing === undefined) return false;
    const current = existing.attendees ?? [];
    const others = current.filter((attendee) => attendee.email.toLowerCase() !== answer.email);
    const attendees = [...others, { ...current.find((attendee) => attendee.email.toLowerCase() === answer.email), email: answer.email, responseStatus: responseOf(answer.partstat) }];
    await this.client.patchEvent(target.ref, target.calendarId, existing.id, { attendees }, { timeZone: target.timeZone });
    return true;
  }

  // SPEC-8/R-13: Google không import riêng một lần lặp (SRC-1#L417): tìm lần khớp UID + RECURRENCE-ID trong chuỗi có sẵn (DSN-2/RZ-13),
  // REQUEST patch lần đó, CANCEL xóa riêng lần đó. Chưa có chuỗi → 'noSeries'; có chuỗi mà không có lần khớp → không có gì để áp.
  private async applyOccurrence(target: Target, event: InvitationEvent): Promise<'applied' | 'none' | 'noSeries'> {
    const instances = (await this.client.listEvents(target.ref, target.calendarId, { iCalUID: event.uid, singleEvents: true })).items;
    if (instances.length === 0) {
      // SPEC-8/R-11: chuỗi chỉ còn dạng cancelled (Google vẫn đọc được sự kiện đã xóa, SRC-1#L412) → thư không bao giờ áp được.
      // CalendarListOptions chưa khai báo showDeleted; client chuyển nguyên mọi tùy chọn thành tham số truy vấn.
      const deleted = { iCalUID: event.uid, singleEvents: false, showDeleted: true };
      const series = (await this.client.listEvents(target.ref, target.calendarId, deleted)).items;
      if (series.some((item) => item.status === 'cancelled')) throw new UnusableInvitationError('Chuỗi lặp đã bị hủy');
      return 'noSeries';
    }
    const occurrence = matchingOccurrence(instances, event);
    if (occurrence === undefined) return 'none';
    if (event.method === 'CANCEL') {
      await this.client.deleteEvent(target.ref, target.calendarId, occurrence.id);
      return 'applied';
    }
    if ((occurrence.sequence ?? 0) > event.sequence) throw new UnusableInvitationError('Lời mời cũ hơn bản đang có');
    await this.client.patchEvent(
      target.ref,
      target.calendarId,
      occurrence.id,
      {
        sequence: event.sequence,
        summary: event.summary,
        ...(event.description === null ? {} : { description: event.description }),
        ...(event.location === null ? {} : { location: event.location }),
        // SPEC-8/R-27: tệp theo lần cập nhật mới nhất của lời mời (mảng rỗng xoá tệp cũ).
        attachments: event.attachments.map(({ title, mimeType, fileUrl }) => ({ fileUrl, title, ...(mimeType === null ? {} : { mimeType }) })),
        start: timeOf(event.start),
        end: timeOf(event.end),
      },
      { timeZone: target.timeZone },
    );
    return 'applied';
  }

  // SPEC-8/R-08: lệnh hủy gỡ sự kiện khớp iCalUID.
  private async cancel(target: Target, event: InvitationEvent): Promise<boolean> {
    const matches = await this.byUid(target, event.uid);
    for (const match of matches) await this.client.deleteEvent(target.ref, target.calendarId, match.id);
    return matches.length > 0;
  }
}
