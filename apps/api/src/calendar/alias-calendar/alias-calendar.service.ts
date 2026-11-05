import { Inject, Injectable } from '@nestjs/common';
import { CONFIG } from '../../common/config/config.module';
import { CalendarApiError, CalendarClient, type CalendarRef } from '../../google/calendar.client';
import { GOOGLE_FLOW } from '../../google/google-flow';
import type { Tx } from '../../db/transaction';
import { AliasCalendarRepository } from './alias-calendar.repository';

export interface AliasCalendar {
  calendarId: string;
  timeZone: string;
}

export class AliasCalendarOwnerMissingError extends Error {
  constructor() {
    super('Tài khoản không phải alias có hub');
    this.name = 'AliasCalendarOwnerMissingError';
  }
}

const isNotFound = (error: unknown): boolean => error instanceof CalendarApiError && error.status === 404;

// DSN-2/CMP-02, RZ-01: gắn một lịch phụ trên hub cho mỗi alias; tạo lúc cấp phát và tạo bù lúc mở khi chưa có hay đã mất.
@Injectable()
export class AliasCalendarService {
  constructor(
    @Inject(AliasCalendarRepository) private readonly repository: AliasCalendarRepository,
    @Inject(CalendarClient) private readonly client: CalendarClient,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
  ) {}

  // Lịch của alias, dùng lại nếu có; không có dòng hay calendars.get trả 404 thì tạo bù trong khóa `cal:` (SPEC-8/R-01).
  async ensure(accountId: string): Promise<AliasCalendar> {
    const ref = await this.ref(accountId);
    const known = await this.repository.calendarId(accountId);
    if (known !== null) {
      const found = await this.reuse(ref, known);
      if (found !== null) return found;
    }
    // SPEC-8/R-01: đọc lại trong khóa, vẫn thiếu thì tạo đúng một lịch và UPSERT dòng.
    return this.repository.withCalendarLock(accountId, async (tx) => {
      const current = await this.repository.calendarId(accountId, tx);
      if (current !== null) {
        const found = await this.reuse(ref, current);
        if (found !== null) return found;
      }
      return this.create(tx, accountId, ref);
    });
  }

  // DSN-2/RZ-01: hasCalendar của bước cấp phát đọc lại bằng calendars.get.
  async exists(accountId: string): Promise<boolean> {
    const calendarId = await this.repository.calendarId(accountId);
    if (calendarId === null) return false;
    try {
      await this.client.getCalendar(await this.ref(accountId), calendarId);
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  private async ref(accountId: string): Promise<CalendarRef & { address: string }> {
    const owner = await this.repository.owner(accountId);
    if (owner === null) throw new AliasCalendarOwnerMissingError();
    return { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress, address: owner.address };
  }

  // SPEC-8/R-14: lịch có timeZone khác múi giờ công ty thì patch lại lúc đọc. Lịch không còn (404) trả null.
  private async reuse(ref: CalendarRef, calendarId: string): Promise<AliasCalendar | null> {
    const timeZone = this.config.company.timezone;
    try {
      const calendar = await this.client.getCalendar(ref, calendarId);
      if (calendar.timeZone !== timeZone) await this.client.patchCalendar(ref, calendarId, {}, { timeZone });
      return { calendarId, timeZone };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  // SPEC-8/R-01: lịch phụ mới (summary là địa chỉ alias), không bao giờ dùng `primary` của hub. SPEC-8/R-14: timeZone công ty đặt rõ.
  private async create(tx: Tx, accountId: string, ref: CalendarRef & { address: string }): Promise<AliasCalendar> {
    const timeZone = this.config.company.timezone;
    const calendar = await this.client.insertCalendar({ flow: ref.flow, mailbox: ref.mailbox }, { summary: ref.address }, { timeZone });
    await this.repository.upsert(tx, accountId, calendar.id);
    return { calendarId: calendar.id, timeZone };
  }
}
