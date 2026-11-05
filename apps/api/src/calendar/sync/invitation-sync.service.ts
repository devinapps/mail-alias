import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../../common/config/config.module';
import { PG_POOL } from '../../db/db.module';
import { CalendarClient, type CalendarAttendee, type CalendarEvent, type CalendarEventTime, type CalendarRef } from '../../google/calendar.client';
import { GmailMailClient } from '../../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
import { AliasCalendarRepository } from '../alias-calendar/alias-calendar.repository';
import { AliasCalendarOwnerMissingError, AliasCalendarService } from '../alias-calendar/alias-calendar.service';
import { EventGuestRepository } from '../event-guest.repository';
import { type EventTime, type InvitationEvent, readInvitations } from '../ical/ical-reader';
import { AppliedInvitationRepository } from './applied-invitation.repository';
import { searchInvitations } from './invitation-search';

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

const RESPONSE: Record<string, CalendarAttendee['responseStatus']> = { ACCEPTED: 'accepted', DECLINED: 'declined', TENTATIVE: 'tentative' };
const responseOf = (partstat: string): CalendarAttendee['responseStatus'] => RESPONSE[partstat] ?? 'needsAction';

// Giờ có múi giờ gửi dạng thời điểm UTC: client đóng timeZone công ty lên mọi mốc (DSN-2/IC-01), thời điểm tuyệt đối giữ đúng giờ.
const timeOf = (time: EventTime): CalendarEventTime => (time.allDay ? { date: time.date } : { dateTime: time.instant });

// DSN-2/CMP-03: đồng bộ lời mời của một alias, đường chính. Lỗi từng thư (RZ-11) là PLAN-9/TK-12, lần lặp (R-13) là PLAN-9/TK-13.
@Injectable()
export class InvitationSyncService {
  private readonly applied: AppliedInvitationRepository;
  private readonly guests: EventGuestRepository;

  constructor(
    @Inject(PG_POOL) pool: Pool,
    @Inject(AliasCalendarRepository) private readonly repository: AliasCalendarRepository,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Inject(AliasCalendarService) private readonly calendars: AliasCalendarService,
    @Inject(CalendarClient) private readonly client: CalendarClient,
    @Inject(GmailMailClient) private readonly gmail: GmailMailClient,
  ) {
    this.applied = new AppliedInvitationRepository(pool);
    this.guests = new EventGuestRepository(pool);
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
    for (const { message, fromSpam } of found) {
      // SPEC-8/R-10: bản ghi theo alias và thư; thư đã áp thì không import lại.
      if (await this.applied.isSettled(accountId, message.id)) continue;
      const load = async (attachmentId: string) => (await this.gmail.getAttachment(ref, message.id, attachmentId)).toString('base64url');
      const events = await readInvitations(message.payload ?? {}, load, this.config.company.timezone);
      // Lần lặp riêng (RECURRENCE-ID) thuộc PLAN-9/TK-13: thư đó chưa được áp và chưa ghi bản ghi.
      if (events.some((event) => event.recurrenceId !== null)) continue;
      for (const event of events) {
        if (event.method === 'REQUEST') {
          if (await this.importRequest(target, event, fromSpam)) summary.created += 1;
        } else if (event.method === 'REPLY') {
          if (await this.applyReply(target, event)) summary.updatedAnswers += 1;
        } else if (await this.cancel(target, event)) summary.cancelled += 1;
      }
      // SPEC-8/R-09: lời mời từ Spam vẫn áp và được đếm cho dòng tóm tắt.
      if (fromSpam && events.some((event) => event.method === 'REQUEST')) summary.fromSpam += 1;
      await this.applied.markApplied(accountId, message.id);
    }
    return summary;
  }

  private async byUid(target: Target, uid: string): Promise<CalendarEvent[]> {
    return (await this.client.listEvents(target.ref, target.calendarId, { iCalUID: uid, singleEvents: false })).items;
  }

  // SPEC-8/R-08: lời mời mới hay bản sửa → events.import (cùng iCalUID là cập nhật, DSN-2/DM-09); trả true khi sự kiện mới.
  private async importRequest(target: Target, event: InvitationEvent, fromSpam: boolean): Promise<boolean> {
    const existing = (await this.byUid(target, event.uid))[0];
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
        start: timeOf(event.start),
        end: timeOf(event.end),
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

  // SPEC-8/R-08: lệnh hủy gỡ sự kiện khớp iCalUID.
  private async cancel(target: Target, event: InvitationEvent): Promise<boolean> {
    const matches = await this.byUid(target, event.uid);
    for (const match of matches) await this.client.deleteEvent(target.ref, target.calendarId, match.id);
    return matches.length > 0;
  }
}
