import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { CalendarApiError, CalendarClient, type CalendarAttachment, type CalendarEvent, type CalendarEventInput, type CalendarRef } from '../google/calendar.client';
import { GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { AliasCalendarRepository } from './alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from './alias-calendar/alias-calendar.service';
import { CalendarReadService, eventAttachments, type EventSummary, type OwnEvent } from './calendar-read.service';
import type { CreateEventDto } from './dto/event.dto';
import { EventFilesService } from './event-files.service';
import { EventGuestRepository } from './event-guest.repository';
import { MAX_EVENT_FILES } from './event-files.service';
import type { OutgoingEvent, OutgoingTime } from './ical/ical-writer';
import { CalendarMailer, SendAsMissingError } from './mailer/calendar-mailer';
import { PendingEmailRepository, type PendingEmail, type PendingEmailKind } from './mailer/pending-email.repository';
import { ResendService, type ResendOutcome } from './mailer/resend.service';
import { meetLink } from './meet-link';

export interface CreateEventResult {
  event: EventSummary;
  outcome: 'sent' | 'partial' | 'no_guests';
  message?: string;
  // SPEC-8/R-29: khách chưa cấp được quyền xem tệp; chỉ có khi khác rỗng.
  shareFailed?: string[];
}

export interface UpdateEventResult {
  event: EventSummary;
  outcome: 'sent' | 'partial' | 'no_guests';
  message?: string;
  shareFailed?: string[];
}

// DSN-2/API-12.
export interface ShareFilesResult {
  failed: string[];
}

export interface CancelEventResult {
  outcome: 'sent' | 'partial' | 'no_guests' | 'already_cancelled';
  message?: string;
}

export interface ResendResult {
  outcome: ResendOutcome;
  message?: string;
}

export type EditScope = 'this' | 'all';

export interface UpdateEventInput {
  title?: string;
  start?: string;
  end?: string;
  guests?: string[];
  location?: string | null;
  description?: string | null;
  attachments?: { fileId?: string; url?: string }[];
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

// Mốc của Google (date hay dateTime) sang mốc trong thư.
function outgoing(time: CalendarEvent['start']): OutgoingTime {
  return time?.date !== undefined ? { allDay: true, date: time.date } : { allDay: false, instant: new Date(time?.dateTime ?? '').toISOString() };
}

// DSN-2/DM-07: người tổ chức là địa chỉ alias ghi lúc tạo, hoặc organizer của lời mời đã nhận.
const organizerOf = (event: CalendarEvent): string => (event.extendedProperties?.private?.organizer ?? event.organizer?.email ?? '').toLowerCase();

const mailFile = (file: CalendarAttachment): { url: string; title?: string; mimeType?: string } => ({ url: file.fileUrl, title: file.title, mimeType: file.mimeType });

// SPEC-8/R-29, DSN-2/RZ-29: Google Calendar của khách bỏ ATTACH trong thư, nên mô tả của thư thêm khối tên và link từng tệp (chỉ host Drive, R-27).
const fileBlock = (files: CalendarAttachment[]): string | null => {
  const lines = eventAttachments({ attachments: files }).map((file) => {
    const name = file.title.replace(/\s+/g, ' ').trim();
    return name === '' ? file.url : `${name}: ${file.url}`;
  });
  return lines.length === 0 ? null : `Tệp đính kèm:\n${lines.join('\n')}`;
};

const notOrganizer = (): AppError => new AppError('NOT_ORGANIZER', 403);

// SPEC-8/R-29: tệp Drive của sự kiện (id lưu cùng attachment khi gắn).
const fileIdsOf = (event: CalendarEvent): string[] => (event.attachments ?? []).flatMap((file) => (file.fileId === undefined ? [] : [file.fileId]));

const shareResult = (failed: string[]): { shareFailed?: string[] } => (failed.length > 0 ? { shareFailed: failed } : {});

const timeMs = (time: CalendarEvent['start']): number => Date.parse(time?.date ?? time?.dateTime ?? '');

// Dời mốc `time` của sự kiện gốc đi `deltaMs` (sửa "mọi lần" từ một lần lặp).
function shift(time: CalendarEvent['start'], deltaMs: number): { date: string } | { dateTime: string } {
  const moved = new Date(timeMs(time) + deltaMs).toISOString();
  return time?.date !== undefined ? { date: moved.slice(0, 10) } : { dateTime: moved };
}

// Id lần lặp theo quy ước Google: `<id gốc>_<YYYYMMDD>` (cả ngày) hoặc `<id gốc>_<YYYYMMDDTHHMMSSZ>`.
function instanceId(id: string, occurrence: string): string {
  if (occurrence.length === 10) return `${id}_${occurrence.replaceAll('-', '')}`;
  return `${id}_${new Date(occurrence).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`;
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
  private readonly pending: PendingEmailRepository;
  private readonly resender: ResendService;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(AliasCalendarRepository) private readonly repository: AliasCalendarRepository,
    @Inject(CalendarReadService) private readonly reads: CalendarReadService,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Optional() @Inject(AliasCalendarService) private readonly calendars?: AliasCalendarService,
    @Optional() @Inject(CalendarClient) private readonly client?: CalendarClient,
    @Optional() @Inject(GmailMailClient) gmail?: GmailMailClient,
    @Optional() @Inject(EventFilesService) private readonly files?: EventFilesService,
  ) {
    this.mailer = gmail === undefined ? undefined : new CalendarMailer(gmail, this.config.company.timezone);
    this.guests = new EventGuestRepository(pool);
    this.pending = new PendingEmailRepository(pool);
    this.resender = new ResendService(this.pending);
  }

  async create(accountId: string, input: CreateEventDto): Promise<CreateEventResult> {
    const { title, start, end } = validate(input);
    const owner = await this.repository.owner(accountId);
    if (owner === null || this.calendars === undefined || this.client === undefined || this.mailer === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const { client, mailer } = this;
    const ref: CalendarRef = { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress };
    const guests = [...new Set(input.guests.map((guest) => guest.trim().toLowerCase()))];
    // SPEC-8/R-29: tệp quá 5 hay không thuộc Drive của alias bị từ chối trước mọi ghi Google.
    // Lúc tạo chỉ nhận {fileId}; {url} chỉ dùng để giữ tệp cũ khi sửa (DSN-2/API-04).
    if ((input.attachments ?? []).some((ref) => ref.fileId === undefined)) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
    const attachments = await this.resolveFiles(accountId, owner.hubAddress, input.attachments as { fileId: string }[] | undefined);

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
      // SPEC-8/R-29, DSN-2/RZ-29.
      ...(attachments.length > 0 ? { attachments } : {}),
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
    // SPEC-8/R-29: cấp quyền xem trước khi gửi thư; lỗi không chặn lưu hay thư.
    const shared = shareResult(await this.shareFiles_(accountId, owner.hubAddress, attachments.map((file) => file.fileId), guests));
    if (guests.length === 0) return { event, outcome: 'no_guests' };

    const instant = (value: string): OutgoingTime => (input.allDay ? { allDay: true, date: value } : { allDay: false, instant: new Date(value).toISOString() });
    // SPEC-8/R-20: link Meet đúng một lần trong mô tả của lời mời.
    const description = [input.description, link, fileBlock(attachments)].filter((part): part is string => !!part).join('\n\n');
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
          event: { uid: iCalUID, sequence: 0, summary: title, description: description || null, location: input.location ?? null, start: instant(start), end: instant(end), attendees: guests.map((email) => ({ email })), rrule: input.recurrence ?? null, meetUrl: link, attachments: attachments.map(mailFile) },
        },
      });
    } catch {
      // SPEC-8/R-18, DSN-2/RZ-18: đã lưu mà thư lỗi là kết quả một phần; khách được chụp lại để gửi lại.
      await this.pending.add(accountId, id, 'request', guests);
      return { event, outcome: 'partial', message: PARTIAL_MESSAGE, ...shared };
    }
    return { event, outcome: sent.length === 0 ? 'no_guests' : 'sent', ...shared };
  }

  // DSN-2/API-04: sửa "lần này" (patch lần lặp) hay "mọi lần" (patch sự kiện gốc).
  async update(accountId: string, eventId: string, scope: EditScope, input: UpdateEventInput): Promise<UpdateEventResult> {
    // SPEC-8/R-22: đã hủy hay không thuộc alias là 404.
    const { event, calendarId, ref, address } = await this.reads.loadOwnEvent(accountId, eventId);
    // SPEC-8/R-03: chỉ người tổ chức được sửa; 403 trước mọi ghi Google hay thư.
    if (organizerOf(event) !== address.toLowerCase()) throw notOrganizer();
    const { client, mailer } = this.ready();
    const target = await this.target(ref, calendarId, event, scope);

    const allDay = event.start?.date !== undefined;
    const current = (time: CalendarEvent['start']) => (allDay ? time!.date! : time!.dateTime!);
    const start = input.start ?? current(event.start);
    const end = input.end ?? current(event.end);
    // SPEC-8/R-05: cùng kiểm như lúc tạo.
    validate({ title: input.title ?? event.summary ?? '', start, end, allDay, guests: [], addMeet: false });

    const iCalUID = target.iCalUID ?? `${target.id}@google.com`;
    const stored = await this.storedGuests(accountId, iCalUID);
    // DSN-2/DM-08: khách thuộc cả chuỗi; sửa "lần này" không đổi khách.
    const next = scope === 'all' && input.guests !== undefined ? [...new Set(input.guests.map((guest) => guest.trim().toLowerCase()))] : stored;
    // SPEC-8/R-06, DSN-2/RZ-06: khách thêm và khách bỏ so với danh sách cũ.
    const added = next.filter((guest) => !stored.includes(guest));
    const removed = stored.filter((guest) => !next.includes(guest));
    const kept = next.filter((guest) => stored.includes(guest));
    // SPEC-8/R-06: không send-as thì chặn trước mọi ghi Google.
    if (next.length + removed.length > 0) await this.assertCanSend(mailer, ref, address);
    // SPEC-8/R-29: danh sách tệp mới thay toàn bộ (chỉ scope=all); kiểm trước mọi ghi Google.
    const files = scope === 'all' && input.attachments !== undefined ? await this.keepOrResolve(accountId, ref.mailbox, target, input.attachments) : undefined;

    const sequence = (target.sequence ?? 0) + 1;
    // SPEC-8/R-03, DSN-2/RZ-03: chỉ tiêu đề, thời gian, địa điểm, mô tả; organizer, attendees và Meet giữ nguyên.
    const body: CalendarEventInput = { sequence };
    if (input.title !== undefined) body.summary = input.title.trim();
    if (input.location !== undefined) body.location = input.location ?? '';
    if (input.description !== undefined) body.description = input.description ?? '';
    if (files !== undefined) body.attachments = files;
    if (input.start !== undefined || input.end !== undefined) {
      const time = (value: string) => (allDay ? { date: value } : { dateTime: value });
      if (target === event) {
        body.start = time(start);
        body.end = time(end);
      } else {
        // SPEC-8/R-13: "mọi lần" từ một lần lặp dời cả chuỗi cùng độ dời.
        body.start = shift(target.start, Date.parse(start) - timeMs(event.start));
        body.end = shift(target.end, Date.parse(end) - timeMs(event.end));
      }
    }
    // SPEC-8/R-06, R-14: client gửi sendUpdates=none và timeZone công ty.
    const patched = await client.patchEvent(ref, calendarId, target.id, body, { timeZone: this.config.company.timezone });

    await this.pool.query('DELETE FROM event_guest WHERE account_id = $1 AND ical_uid = $2 AND address = ANY($3::text[])', [accountId, iCalUID, removed]);
    await this.guests.add(accountId, iCalUID, added);
    // SPEC-8/R-29, DSN-2/RZ-29: chỉ cấp cho tệp mới (mọi khách) và khách mới (mọi tệp); không thu hồi quyền đã cấp.
    const before = fileIdsOf(target);
    const after = files === undefined ? before : files.flatMap((file) => (file.fileId === undefined ? [] : [file.fileId]));
    const newFiles = after.filter((id) => !before.includes(id));
    const keptFiles = after.filter((id) => before.includes(id));
    const failed = new Set([...(await this.shareFiles_(accountId, ref.mailbox, newFiles, next)), ...(await this.shareFiles_(accountId, ref.mailbox, keptFiles, added))]);
    const shared = shareResult(next.filter((guest) => failed.has(guest)));
    // Dời cả chuỗi đổi id các lần lặp; trả sự kiện đã patch.
    const summary = await this.summary(accountId, target.id);
    if (next.length + removed.length === 0) return { event: summary, outcome: 'no_guests', ...shared };

    const mail: OutgoingEvent = { ...this.outgoingEvent(patched, iCalUID, sequence, next), ...this.recurrenceId(target) };
    const sender = await this.sender(accountId, address);
    const send = async (guests: string[], method: 'REQUEST' | 'CANCEL', event: OutgoingEvent) =>
      (await mailer.send({ ref, alias: sender, calendarId, guests, message: { method, organizer: address, event } })).length;
    // SPEC-8/R-06, R-07: bản sửa cho khách giữ lại; lời mời cho khách mới (SEQUENCE 0: lần đầu họ nhận sự kiện, tiêu đề "Invitation:"); hủy cho khách bị bỏ.
    const groups: [PendingEmailKind, string[], 'REQUEST' | 'CANCEL', OutgoingEvent][] = [
      ['update', kept, 'REQUEST', mail],
      ['request', added, 'REQUEST', { ...mail, sequence: 0 }],
      ['cancel', removed, 'CANCEL', { ...mail, attendees: removed.map((email) => ({ email })) }],
    ];
    let delivered = 0;
    for (const [index, [, guests, method, event]] of groups.entries()) {
      try {
        delivered += await send(guests, method, event);
      } catch {
        // SPEC-8/R-18, DSN-2/RZ-18: đã lưu mà thư lỗi là kết quả một phần; nhóm lỗi và các nhóm chưa gửi chờ gửi lại.
        for (const [kind, rest] of groups.slice(index)) await this.pending.add(accountId, target.id, kind, rest);
        return { event: summary, outcome: 'partial', message: PARTIAL_MESSAGE, ...shared };
      }
    }
    return { event: summary, outcome: delivered === 0 ? 'no_guests' : 'sent', ...shared };
  }

  // DSN-2/API-12, SPEC-8/R-29: cấp lại quyền xem mọi tệp hiện tại cho khách hiện tại.
  async shareFiles(accountId: string, eventId: string): Promise<ShareFilesResult> {
    // SPEC-8/R-22: như API-02, không thuộc alias hay đã hủy là 404.
    const { event, ref, address } = await this.reads.loadOwnEvent(accountId, eventId);
    // SPEC-8/R-03: chỉ người tổ chức.
    if (organizerOf(event) !== address.toLowerCase()) throw notOrganizer();
    const guests = await this.storedGuests(accountId, event.iCalUID ?? `${event.id}@google.com`);
    return { failed: await this.shareFiles_(accountId, ref.mailbox, fileIdsOf(event), guests) };
  }

  // DSN-2/API-04 0.7.0 (SRC-106): tệp đang có trên sự kiện (theo fileId, hay theo url khi không có fileId) giữ nguyên, không kiểm lại quyền sở hữu;
  // tệp mới đi qua resolve (thẻ của alias). url không khớp tệp nào đang có là 422; tổng quá 5 là 422.
  private async keepOrResolve(
    accountId: string,
    hubAddress: string,
    event: CalendarEvent,
    refs: { fileId?: string; url?: string }[],
  ): Promise<CalendarAttachment[]> {
    const current = event.attachments ?? [];
    const kept: CalendarAttachment[] = [];
    const fresh: { fileId: string }[] = [];
    const seen = new Set<string>();
    for (const ref of refs) {
      const key = ref.fileId ?? `url:${ref.url ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (ref.fileId !== undefined) {
        const existing = current.find((file) => file.fileId === ref.fileId);
        if (existing) kept.push(existing);
        else fresh.push({ fileId: ref.fileId });
      } else {
        const existing = current.find((file) => file.fileId === undefined && file.fileUrl === ref.url);
        if (!existing) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
        kept.push(existing);
      }
    }
    if (kept.length + fresh.length > MAX_EVENT_FILES) throw new AppError(ErrorCode.UNPROCESSABLE_ENTITY, 422);
    return [...kept, ...(await this.resolveFiles(accountId, hubAddress, fresh))];
  }

  private async resolveFiles(accountId: string, hubAddress: string, refs: { fileId: string }[] | undefined): Promise<(CalendarAttachment & { fileId: string })[]> {
    if (refs === undefined || refs.length === 0) return [];
    if (this.files === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return this.files.resolve(accountId, hubAddress, refs);
  }

  private async shareFiles_(accountId: string, hubAddress: string, fileIds: string[], guests: string[]): Promise<string[]> {
    if (fileIds.length === 0 || guests.length === 0 || this.files === undefined) return [];
    return this.files.share(accountId, hubAddress, fileIds, guests);
  }

  // DSN-2/API-05: hộp xác nhận ở web; API gửi CANCEL cho mọi khách rồi mới xóa.
  async cancel(accountId: string, eventId: string, scope: EditScope, occurrence?: string): Promise<CancelEventResult> {
    const id = scope === 'this' && occurrence !== undefined && !eventId.includes('_') ? instanceId(eventId, occurrence) : eventId;
    let own: OwnEvent;
    try {
      own = await this.reads.loadOwnEvent(accountId, id);
    } catch (error) {
      // SPEC-8/R-22: hủy sự kiện đã hủy trả thành công, không gửi thư.
      if (await this.isCancelled(accountId, id)) return { outcome: 'already_cancelled' };
      throw error;
    }
    const { event, calendarId, ref, address } = own;
    // SPEC-8/R-03: chỉ người tổ chức được hủy; 403 trước mọi ghi Google hay thư.
    if (organizerOf(event) !== address.toLowerCase()) throw notOrganizer();
    const { client, mailer } = this.ready();
    const target = await this.target(ref, calendarId, event, scope);
    const iCalUID = target.iCalUID ?? `${target.id}@google.com`;
    const guests = await this.storedGuests(accountId, iCalUID);
    // SPEC-8/R-06: không send-as thì không xóa, không gửi.
    if (guests.length > 0) await this.assertCanSend(mailer, ref, address);

    let outcome: CancelEventResult['outcome'] = 'no_guests';
    // Hủy thay mọi thư chờ cũ của sự kiện (SPEC-8/R-22: sự kiện đã hủy không gửi thư nào nữa).
    await this.pending.clear(accountId, target.id);
    if (guests.length > 0) {
      // SPEC-8/R-06, X-01: gửi hủy cho mọi khách trước khi xóa.
      if (!(await this.sendCancel(accountId, own, target, iCalUID, guests))) {
        // SPEC-8/R-18, SRC-1#L154: thư lỗi thì chưa xóa, giữ danh sách khách cho lần gửi lại; gửi lại đạt mới xóa.
        await this.pending.add(accountId, target.id, 'cancel', guests);
        return { outcome: 'partial', message: PARTIAL_MESSAGE };
      }
      outcome = 'sent';
    }
    await client.deleteEvent(ref, calendarId, target.id);
    return { outcome };
  }

  // DSN-2/API-07: gửi lại các thư chờ của sự kiện, dựng lại nội dung từ sự kiện hiện tại và khách đã chụp.
  async resend(accountId: string, eventId: string): Promise<ResendResult> {
    const { client, mailer } = this.ready();
    const outcome = await this.resender.resend(accountId, eventId, async (row: PendingEmail) => {
      const own = await this.reads.loadOwnEvent(accountId, row.eventId);
      const { event, calendarId, ref, address } = own;
      const iCalUID = event.iCalUID ?? `${event.id}@google.com`;
      const stored = await this.storedGuests(accountId, iCalUID);
      if (row.kind === 'cancel' && row.recipients.every((guest) => stored.includes(guest))) {
        // Hủy cả sự kiện (khách vẫn trong danh sách): gửi đạt rồi mới xóa.
        if (!(await this.sendCancel(accountId, own, event, iCalUID, row.recipients))) return false;
        await client.deleteEvent(ref, calendarId, event.id);
        return true;
      }
      // RSVP (kind reply) chưa ghi dòng chờ ở task này.
      if (row.kind === 'reply') throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
      const current = event.sequence ?? 0;
      const base: OutgoingEvent = { ...this.outgoingEvent(event, iCalUID, current, stored), ...this.recurrenceId(event) };
      // request: lời mời lần đầu (SEQUENCE 0); update: bản sửa; cancel: hủy cho khách bị bỏ khi sửa.
      const message =
        row.kind === 'cancel'
          ? { method: 'CANCEL' as const, event: { ...base, attendees: row.recipients.map((email) => ({ email })) } }
          : { method: 'REQUEST' as const, event: row.kind === 'request' ? { ...base, sequence: 0 } : base };
      try {
        await mailer.send({ ref, alias: await this.sender(accountId, address), calendarId, guests: row.recipients, message: { ...message, organizer: address } });
        return true;
      } catch {
        return false;
      }
    });
    // SPEC-8/R-18: vẫn lỗi thì giữ câu kết quả một phần.
    return outcome === 'partial' ? { outcome, message: PARTIAL_MESSAGE } : { outcome };
  }

  // SPEC-8/R-06: thư hủy cả sự kiện cho `guests`; R-13: một lần lặp thì thư mang RECURRENCE-ID. Trả false khi gửi lỗi.
  private async sendCancel(accountId: string, own: OwnEvent, target: CalendarEvent, iCalUID: string, guests: string[]): Promise<boolean> {
    const { ref, calendarId, address } = own;
    try {
      await this.mailer!.send({
        ref,
        alias: await this.sender(accountId, address),
        calendarId,
        guests,
        message: { method: 'CANCEL', organizer: address, event: { ...this.outgoingEvent(target, iCalUID, (target.sequence ?? 0) + 1, guests, false), ...this.recurrenceId(target) } },
      });
      return true;
    } catch {
      return false;
    }
  }

  // SPEC-8/R-13, DSN-2/RZ-13: "lần này" là chính lần lặp (hay sự kiện đơn); "mọi lần" là sự kiện gốc của chuỗi.
  private async target(ref: CalendarRef, calendarId: string, event: CalendarEvent, scope: EditScope): Promise<CalendarEvent> {
    if (scope === 'this') {
      if (event.recurrence !== undefined) throw new AppError(ErrorCode.BAD_REQUEST, 400);
      return event;
    }
    if (event.recurringEventId === undefined) return event;
    return this.client!.getEvent(ref, calendarId, event.recurringEventId, { timeZone: this.config.company.timezone });
  }

  // SPEC-8/R-20: link Meet giữ nguyên, nằm đúng một lần trong mô tả của thư.
  private outgoingEvent(event: CalendarEvent, uid: string, sequence: number, guests: string[], withFiles = true): OutgoingEvent {
    const description = [event.description, linkOf(event), withFiles ? fileBlock(event.attachments ?? []) : null].filter((part): part is string => !!part).join('\n\n');
    return {
      uid,
      sequence,
      summary: event.summary ?? '',
      description: description || null,
      location: event.location || null,
      start: outgoing(event.start),
      end: outgoing(event.end),
      attendees: guests.map((email) => ({ email })),
      // SPEC-8/R-13: sự kiện gốc của chuỗi mang RRULE; R-20: link Meet cho nút Join.
      rrule: event.recurrence?.find((rule) => rule.startsWith('RRULE:')) ?? null,
      meetUrl: linkOf(event),
      // SPEC-8/R-29: cập nhật gửi khách mang các tệp của sự kiện.
      attachments: (event.attachments ?? []).map(mailFile),
    };
  }

  // SPEC-8/R-13: thư cho riêng một lần lặp mang RECURRENCE-ID.
  private recurrenceId(event: CalendarEvent): Pick<OutgoingEvent, 'recurrenceId'> {
    return event.originalStartTime === undefined ? {} : { recurrenceId: outgoing(event.originalStartTime) };
  }

  private async isCancelled(accountId: string, eventId: string): Promise<boolean> {
    const owner = await this.repository.owner(accountId);
    if (owner === null || this.calendars === undefined || this.client === undefined) return false;
    const { calendarId } = await this.calendars.ensure(accountId);
    const event = await this.client.getEvent({ flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress }, calendarId, eventId).catch(() => null);
    return event?.status === 'cancelled';
  }

  private ready(): { client: CalendarClient; mailer: CalendarMailer } {
    if (this.client === undefined || this.mailer === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return { client: this.client, mailer: this.mailer };
  }

  private async assertCanSend(mailer: CalendarMailer, ref: CalendarRef, address: string): Promise<void> {
    await mailer.assertCanSend(ref, address).catch((error: unknown) => {
      throw error instanceof SendAsMissingError ? new AppError('NO_SEND_AS', 409, error.details) : error;
    });
  }

  // SPEC-8/R-07: danh sách khách app tự giữ.
  private async storedGuests(accountId: string, iCalUID: string): Promise<string[]> {
    const result = await this.pool.query<{ address: string }>('SELECT address FROM event_guest WHERE account_id = $1 AND ical_uid = $2 ORDER BY address', [accountId, iCalUID]);
    return result.rows.map((row) => row.address);
  }

  private async sender(accountId: string, address: string): Promise<{ address: string; displayName: string }> {
    return { address, displayName: await this.displayName(accountId) };
  }

  private async summary(accountId: string, eventId: string): Promise<EventSummary> {
    const detail = await this.reads.detail(accountId, eventId);
    return {
      id: detail.id,
      title: detail.title,
      start: detail.start,
      end: detail.end,
      allDay: detail.allDay,
      hasMeet: detail.hasMeet,
      fromSpam: detail.fromSpam,
      isOrganizer: detail.isOrganizer,
    };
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
