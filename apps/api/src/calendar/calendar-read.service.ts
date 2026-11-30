import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { CalendarApiError, CalendarClient, type CalendarEvent, type CalendarEventTime, type CalendarRef } from '../google/calendar.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { AliasCalendarRepository } from './alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from './alias-calendar/alias-calendar.service';
import { dialDigits, meetLink } from './meet-link';

export interface EventSummary {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  hasMeet: boolean;
  fromSpam: boolean;
  isOrganizer: boolean;
}

export interface EventMeet {
  code: string;
  joinUrl: string;
  dialIn: string[];
  pin: string | null;
  source: 'conference' | 'text';
}

export interface EventDetail extends EventSummary {
  location: string | null;
  description: string | null;
  organizer: string | null;
  guests: { address: string; response: string }[];
  recurrence: string | null;
  isGuest: boolean;
  myResponse: string | null;
  meet: EventMeet | null;
  attachments: (EventAttachment & { fileId: string | null })[];
}

export interface EventAttachment {
  title: string;
  mimeType: string | null;
  url: string;
}

// Sự kiện của alias đăng nhập, kèm lịch và ref mạo danh; bước đầu chung của đọc chi tiết, sửa, RSVP, Meet (TK-08 trở đi).
export interface OwnEvent {
  event: CalendarEvent;
  calendarId: string;
  ref: CalendarRef;
  address: string;
}

const MAX_DAYS = 42;
const DAY_MS = 86_400_000;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
// Id sự kiện Google (base32hex, lần lặp thêm `_<mốc>`); khác dạng này là sai định dạng, cùng 404 (DSN-2/RZ-02).
const EVENT_ID = /^[A-Za-z0-9_]{1,1024}$/;
const MEET_IN_TEXT = /https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}(?![a-z-])/;

const badRequest = (): AppError => new AppError(ErrorCode.BAD_REQUEST, 400);

// Ngày dạng YYYY-MM-DD có thật, trả số ngày kể từ epoch.
function dayNumber(value: string): number | null {
  const match = DATE.exec(value);
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(ms).toISOString().slice(0, 10) === value ? ms / DAY_MS : null;
}

// Độ lệch (phút) của múi giờ `timeZone` tại thời điểm `ms`.
function offsetMinutes(timeZone: string, ms: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((local - Math.floor(ms / 1000) * 1000) / 60_000);
}

// 00:00 của ngày `day` (số ngày từ epoch) theo múi giờ công ty, dạng RFC 3339 UTC.
function midnightIn(timeZone: string, day: number): string {
  const guess = day * DAY_MS;
  let ms = guess - offsetMinutes(timeZone, guess) * 60_000;
  ms = guess - offsetMinutes(timeZone, ms) * 60_000;
  return new Date(ms).toISOString();
}

// SPEC-8/R-14: mọi mốc trả về theo múi giờ công ty (kèm độ lệch, tính giờ mùa hè), không theo múi giờ Google trả hay của thiết bị.
function inZone(timeZone: string, time: CalendarEventTime | undefined): string {
  if (time?.date !== undefined) return time.date;
  const ms = Date.parse(time?.dateTime ?? '');
  const offset = offsetMinutes(timeZone, ms);
  const local = new Date(ms + offset * 60_000).toISOString().slice(0, 19);
  const abs = Math.abs(offset);
  return `${local}${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

const FILE_HOSTS = new Set(['drive.google.com', 'docs.google.com']);

// SPEC-8/R-27, DSN-2/RZ-27: chỉ tệp có URL https, không user-info, host đúng drive.google.com hoặc docs.google.com.
export function eventAttachments(event: Pick<CalendarEvent, 'attachments'>): EventAttachment[] {
  return (event.attachments ?? []).flatMap((file) => {
    let url: URL;
    try {
      url = new URL(file.fileUrl);
    } catch {
      return [];
    }
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '' || !FILE_HOSTS.has(url.hostname)) return [];
    return [{ title: file.title ?? file.fileUrl, mimeType: file.mimeType ?? null, url: file.fileUrl }];
  });
}

// SPEC-8/R-17, R-21: link họp chỉ dựng lại từ mã; conferenceData (hay hangoutLink) của người tổ chức trước, rồi link tìm thấy trong mô tả.
function meetOf(event: CalendarEvent): EventMeet | null {
  const points = (event.conferenceData?.entryPoints ?? []) as { entryPointType: string; uri: string; label?: string; pin?: string }[];
  const video = [points.find((point) => point.entryPointType === 'video')?.uri, event.hangoutLink].map((uri) => (uri === undefined ? null : meetLink(uri))).find((link) => link !== null);
  if (video) {
    const phones = points.filter((point) => point.entryPointType === 'phone');
    const pin = phones.find((point) => point.pin !== undefined)?.pin;
    return {
      code: video.slice('https://meet.google.com/'.length),
      joinUrl: video,
      dialIn: phones.map((point) => dialDigits(point.uri.replace(/^tel:/, ''), '').number).filter((number) => number !== ''),
      pin: pin === undefined ? null : dialDigits('', pin).pin,
      source: 'conference',
    };
  }
  // SPEC-8/R-21 (0.3.0): chỉ link https đầy đủ trong địa điểm rồi mô tả; địa điểm thắng; không nhận mã trần.
  const link = [event.location, event.description]
    .map((text) => MEET_IN_TEXT.exec(text ?? ''))
    .map((found) => (found ? meetLink(found[0]) : null))
    .find((candidate) => candidate !== null) ?? null;
  return link === null ? null : { code: link.slice('https://meet.google.com/'.length), joinUrl: link, dialIn: [], pin: null, source: 'text' };
}

// DSN-2/CMP-01: đọc lịch của alias đăng nhập (API-01, API-02). Client và AliasCalendarService vắng khi chưa nối Google (test thay bằng bản giả).
@Injectable()
export class CalendarReadService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(AliasCalendarRepository) private readonly repository: AliasCalendarRepository,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Optional() @Inject(AliasCalendarService) private readonly calendars?: AliasCalendarService,
    @Optional() @Inject(CalendarClient) private readonly client?: CalendarClient,
  ) {}

  // DSN-2/API-01: from, to là ngày theo múi giờ công ty, `to` tính cả ngày đó, tối đa 42 ngày.
  async events(accountId: string, from: string, to: string): Promise<{ timeZone: string; events: EventSummary[] }> {
    const first = dayNumber(from);
    const last = dayNumber(to);
    if (first === null || last === null || last < first || last - first + 1 > MAX_DAYS) throw badRequest();
    const timeZone = this.config.company.timezone;
    const own = await this.own(accountId);
    const items: CalendarEvent[] = [];
    let pageToken: string | undefined;
    do {
      // DSN-2/RZ-13: singleEvents mở rộng lần lặp.
      const page = await this.google().listEvents(own.ref, own.calendarId, { timeMin: midnightIn(timeZone, first), timeMax: midnightIn(timeZone, last + 1), timeZone, singleEvents: true, pageToken });
      items.push(...page.items);
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    // SPEC-8/R-22: sự kiện đã hủy không hiện.
    return { timeZone, events: items.filter((event) => event.status !== 'cancelled').map((event) => this.summary(event, own.address)) };
  }

  // DSN-2/API-02.
  async detail(accountId: string, eventId: string): Promise<EventDetail> {
    const { event, calendarId, ref, address } = await this.loadOwnEvent(accountId, eventId);
    const summary = this.summary(event, address);
    const { guests, isGuest, myResponse } = await this.guestsOf(accountId, calendarId, address, event, summary.isOrganizer);
    let recurrence = event.recurrence;
    if (recurrence === undefined && event.recurringEventId !== undefined) recurrence = (await this.google().getEvent(ref, calendarId, event.recurringEventId)).recurrence;
    return {
      ...summary,
      location: event.location ?? null,
      description: event.description ?? null,
      organizer: this.organizerOf(event),
      guests,
      recurrence: recurrence?.find((line) => line.startsWith('RRULE:')) ?? null,
      isGuest,
      myResponse,
      meet: meetOf(event),
      // DSN-2/API-02 0.7.0: fileId để form sửa giữ tệp cũ (SPEC-8/R-29).
      attachments: eventAttachments(event).map((file) => ({ ...file, fileId: summary.isOrganizer ? (event.attachments?.find((raw) => raw.fileUrl === file.url)?.fileId ?? null) : null })),
    };
  }

  // SPEC-8/N-04 (DSN-2/IC-08): cờ của thẻ lời mời tính từ sự kiện mà events.list đã trả, không events.get, không ensure() lịch alias.
  async invitationFlags(accountId: string, calendarId: string, address: string, event: CalendarEvent): Promise<Pick<EventDetail, 'isOrganizer' | 'isGuest' | 'myResponse' | 'meet'>> {
    const { isOrganizer } = this.summary(event, address);
    const { isGuest, myResponse } = await this.guestsOf(accountId, calendarId, address, event, isOrganizer);
    return { isOrganizer, isGuest, myResponse, meet: meetOf(event) };
  }

  private async guestsOf(accountId: string, calendarId: string, address: string, event: CalendarEvent, isOrganizer: boolean) {
    const guestRows = await this.pool.query<{ address: string }>('SELECT address FROM event_guest WHERE account_id = $1 AND ical_uid = $2 ORDER BY address', [accountId, event.iCalUID ?? '']);
    // DSN-2/DM-14: câu trả lời của alias nằm ở dòng attendee mang địa chỉ lịch.
    const responseOf = (guest: string): string => {
      const email = guest === address.toLowerCase() ? calendarId.toLowerCase() : guest;
      return event.attendees?.find((attendee) => attendee.email.toLowerCase() === email)?.responseStatus ?? 'needsAction';
    };
    const guests = guestRows.rows.map((row) => ({ address: row.address, response: responseOf(row.address) }));
    const isGuest = !isOrganizer && guests.some((guest) => guest.address === address.toLowerCase());
    return { guests, isGuest, myResponse: isGuest ? responseOf(address.toLowerCase()) : null };
  }

  // SPEC-8/R-02, R-22: đọc sự kiện trên lịch của alias đăng nhập; id sai định dạng, không có trên lịch đó hay đã hủy đều nhận cùng một 404.
  async loadOwnEvent(accountId: string, eventId: string): Promise<OwnEvent> {
    if (!EVENT_ID.test(eventId)) throw aliasObjectNotFound();
    const own = await this.own(accountId);
    let event: CalendarEvent;
    try {
      event = await this.google().getEvent(own.ref, own.calendarId, eventId, { timeZone: this.config.company.timezone });
    } catch (error) {
      if (error instanceof CalendarApiError && (error.status === 404 || error.status === 410)) throw aliasObjectNotFound();
      throw error;
    }
    if (event.status === 'cancelled') throw aliasObjectNotFound();
    return { event, ...own };
  }

  // SPEC-8/R-02: lịch chọn theo alias trong phiên, không theo gì trình duyệt gửi.
  private async own(accountId: string): Promise<Omit<OwnEvent, 'event'>> {
    const owner = await this.repository.owner(accountId);
    if (owner === null || this.calendars === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const { calendarId } = await this.calendars.ensure(accountId);
    return { calendarId, ref: { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress }, address: owner.address };
  }

  private google(): CalendarClient {
    if (this.client === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return this.client;
  }

  // DSN-2/DM-07: sự kiện alias tạo ghi người tổ chức ở extendedProperties.private.organizer; sự kiện import giữ organizer của lời mời.
  private organizerOf(event: CalendarEvent): string | null {
    return event.extendedProperties?.private?.organizer ?? event.organizer?.email ?? null;
  }

  private summary(event: CalendarEvent, address: string): EventSummary {
    const timeZone = this.config.company.timezone;
    return {
      id: event.id,
      title: event.summary ?? '',
      start: inZone(timeZone, event.start),
      end: inZone(timeZone, event.end),
      allDay: event.start?.date !== undefined,
      hasMeet: meetOf(event) !== null,
      // DSN-2/DM-12.
      fromSpam: event.extendedProperties?.private?.fromSpam === '1',
      isOrganizer: this.organizerOf(event)?.toLowerCase() === address.toLowerCase(),
    };
  }
}
