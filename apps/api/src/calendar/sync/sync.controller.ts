import { Controller, HttpCode, Inject, Optional, Post, Req } from '@nestjs/common';
import { CONFIG } from '../../common/config/config.module';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { getSession, unauthorized } from '../../common/guards/session.guard';
import { CalendarApiError } from '../../google/calendar.client';
import { GmailApiError } from '../../google/gmail-mail.client';
import { InvitationSyncService, type InvitationSyncSummary } from './invitation-sync.service';

// DSN-2/API-09: fixtures/calendar-sync.response.json.
export interface SyncResponse extends InvitationSyncSummary {
  syncedAt: string;
  indexLagNote: true;
}

// Thời điểm `ms` theo múi giờ `timeZone`, dạng RFC 3339 kèm độ lệch (SPEC-8/R-14).
function zoned(timeZone: string, ms: number): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  const local = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  const offset = Math.round((Date.parse(`${local}Z`) - Math.floor(ms / 1000) * 1000) / 60_000);
  const abs = Math.abs(offset);
  return `${local}${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

// DSN-2/RZ-11: Google từ chối quyền (401, 403) dừng lượt; người dùng nhận mã và câu báo thay cho 500.
const denied = (error: unknown): boolean => (error instanceof CalendarApiError || error instanceof GmailApiError) && (error.status === 401 || error.status === 403);

// DSN-2/RZ-11: lỗi quyền thành 502 CALENDAR_SYNC_DENIED; lỗi khác giữ nguyên. Dùng chung với DSN-2/API-10.
export const syncDenied = (error: unknown): unknown =>
  denied(error) ? new AppError('CALENDAR_SYNC_DENIED', 502, { message: 'Chưa đồng bộ được lời mời. Hãy bấm Làm mới.' }) : error;

// DSN-2/CMP-03. SPEC-8/R-02: SessionGuard toàn cục (401 không phiên) và @Roles('alias') (admin 403) trước mọi lời gọi Google.
@Roles('alias')
@Controller('api/calendar')
export class SyncController {
  constructor(
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Optional() @Inject(InvitationSyncService) private readonly sync?: InvitationSyncService,
  ) {}

  @Post('sync')
  @HttpCode(200)
  async run(@Req() request: object): Promise<SyncResponse> {
    const session = getSession(request);
    if (!session) throw unauthorized();
    if (this.sync === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const summary = await this.sync.syncOnce(session.accountId).catch((error: unknown) => {
      throw syncDenied(error);
    });
    // SPEC-8/R-19, DSN-2/RZ-19: lượt của alias đang chạy → 409, web bỏ qua.
    if (summary === null) throw new AppError(ErrorCode.CONFLICT, 409);
    // SPEC-8/R-19: tóm tắt luôn kèm câu báo Gmail lập chỉ mục chậm.
    return { syncedAt: zoned(this.config.company.timezone, Date.now()), ...summary, indexLagNote: true };
  }
}
