import { createHash } from 'node:crypto';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { CalendarApiError, type CalendarClient, type CalendarEvent, type CalendarRef } from '../google/calendar.client';
import type { CalendarReadService, EventMeet } from './calendar-read.service';
import { meetLink } from './meet-link';

export interface MeetResult {
  meet: EventMeet | null;
}

// DSN-2/RZ-20: 429 hoặc 403 rateLimitExceeded của Google.
const rateLimited = (error: unknown): boolean =>
  error instanceof CalendarApiError && (error.status === 429 || (error.status === 403 && /rateLimitExceeded/i.test(error.reason)));

// Link cuộc họp của conferenceData (hay hangoutLink); null khi chưa có hoặc còn pending.
function linkOf(event: CalendarEvent): string | null {
  const video = event.conferenceData?.entryPoints?.find((point) => point.entryPointType === 'video')?.uri;
  return [video, event.hangoutLink].map((uri) => (uri === undefined ? null : meetLink(uri))).find((link) => link !== null) ?? null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// DSN-2/API-08, CMP-06: thêm và gỡ Meet của sự kiện có sẵn. Dựng trong CalendarController như RsvpService để không đổi calendar.module.ts.
export class MeetService {
  // DSN-2/RZ-20: đọc lại link tới khi có hoặc hết 10 giây.
  meetWaitMs = 10_000;
  meetPollMs = 500;

  constructor(
    private readonly reads: CalendarReadService,
    private readonly timeZone: string,
    private readonly client?: CalendarClient,
  ) {}

  async add(accountId: string, eventId: string): Promise<MeetResult> {
    const { event, calendarId, ref, address } = await this.own(accountId, eventId);
    // SPEC-8/R-20: sự kiện đã có link thì trả link đó, không tạo cuộc họp mới.
    if (linkOf(event) === null) {
      const removals = event.extendedProperties?.private?.meetRemovals ?? '0';
      try {
        await this.google().patchEvent(
          ref,
          calendarId,
          event.id,
          {
            extendedProperties: { private: { ...event.extendedProperties?.private, organizer: address, meetRemovals: removals } },
            // SPEC-8/R-20, DSN-2/RZ-20: requestId ổn định = hash(event id + số lần đã gỡ Meet); thử lại trả cùng cuộc họp.
            conferenceData: { createRequest: { requestId: createHash('sha256').update(`${event.id}:${removals}`).digest('hex'), conferenceSolutionKey: { type: 'hangoutsMeet' } } },
          },
          { timeZone: this.timeZone },
        );
      } catch (error) {
        // SPEC-8/R-20: Google giới hạn tạo Meet; patch không thành nên sự kiện giữ nguyên.
        if (rateLimited(error)) throw new AppError('MEET_RATE_LIMITED', 429, { message: 'Chờ một phút rồi thử lại' });
        throw error;
      }
      // SPEC-8/R-20: kết quả được đọc lại; còn pending thì 502.
      if (!(await this.readBack(ref, calendarId, event.id))) throw new AppError('MEET_NO_LINK', 502);
    }
    return { meet: (await this.reads.detail(accountId, eventId)).meet };
  }

  // SPEC-8/R-20: gỡ sau khi người dùng xác nhận ở web; tăng số lần gỡ để thêm lại tạo cuộc họp mới; web nhắc gửi cập nhật.
  async remove(accountId: string, eventId: string): Promise<MeetResult> {
    const { event, calendarId, ref, address } = await this.own(accountId, eventId);
    const removals = String(Number(event.extendedProperties?.private?.meetRemovals ?? '0') + 1);
    await this.google().patchEvent(
      ref,
      calendarId,
      event.id,
      { extendedProperties: { private: { ...event.extendedProperties?.private, organizer: address, meetRemovals: removals } }, conferenceData: null },
      { timeZone: this.timeZone },
    );
    // SPEC-8/R-20: đọc lại xác nhận không còn cuộc họp.
    const after = await this.google().getEvent(ref, calendarId, event.id);
    if (linkOf(after) !== null || after.conferenceData !== undefined) throw new AppError('MEET_NOT_REMOVED', 502);
    return { meet: null };
  }

  private async own(accountId: string, eventId: string) {
    // SPEC-8/R-22: đã hủy hay không thuộc alias là 404, kiểm trước 403.
    const own = await this.reads.loadOwnEvent(accountId, eventId);
    // SPEC-8/R-21: chỉ sự kiện alias tổ chức (organizer ghi lúc tạo); lời mời nhận được giữ Meet của người tổ chức.
    if ((own.event.extendedProperties?.private?.organizer ?? '').toLowerCase() !== own.address.toLowerCase()) throw new AppError('NOT_ORGANIZER', 403);
    return own;
  }

  private async readBack(ref: CalendarRef, calendarId: string, eventId: string): Promise<boolean> {
    const deadline = Date.now() + this.meetWaitMs;
    do {
      if (linkOf(await this.google().getEvent(ref, calendarId, eventId)) !== null) return true;
      await sleep(this.meetPollMs);
    } while (Date.now() < deadline);
    return false;
  }

  private google(): CalendarClient {
    if (this.client === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return this.client;
  }
}
