import type { AliasCalendarRepository } from '../calendar/alias-calendar/alias-calendar.repository';
import type { AliasCalendarService } from '../calendar/alias-calendar/alias-calendar.service';
import type { GoogleFlow } from '../google/google-flow';
import type { WorkspacePreparer } from './workspace-preparer.port';

export class AliasAccountMissingError extends Error {
  constructor() {
    super('Không tìm thấy tài khoản alias của bước cấp phát');
    this.name = 'AliasAccountMissingError';
  }
}

// PLAN-9/TK-03, DSN-2/RZ-01: bước `calendar` của DSN-1/RZ-25 gọi Google thật qua AliasCalendarService (mạo danh hub, calendars.insert,
// INSERT alias_calendar trong khóa `cal:<account_id>`); hasCalendar đọc lại bằng calendars.get. `drive_folder` vẫn hoãn (DeferredWorkspacePreparer, truyền vào).
// `deferred` giữ true vì cổng chỉ có một cờ cho cả hai bước: bỏ cờ thì bước drive_folder mất DEFERRED_NOTE (dấu để chạy bù sau). Hệ quả: bước
// calendar cũng mang dấu này dù đã gọi Google; chạy bù lịch là vô hại vì ensureCalendar idempotent. Tách cờ theo bước cần sửa calendar.step.ts.
export class GoogleWorkspacePreparer implements WorkspacePreparer {
  readonly deferred = true;

  constructor(
    private readonly repository: AliasCalendarRepository,
    private readonly calendars: AliasCalendarService,
    // Bản hoãn cho drive_folder (DeferredWorkspacePreparer).
    private readonly drive: Pick<WorkspacePreparer, 'ensureDriveFolder' | 'hasDriveFolder'>,
  ) {}

  async ensureCalendar(_flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<void> {
    // SPEC-8/R-01, SPEC-8/R-14: một lịch mỗi alias, múi giờ công ty.
    await this.calendars.ensure(await this.accountId(target.address));
  }

  async hasCalendar(_flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<boolean> {
    return this.calendars.exists(await this.accountId(target.address));
  }

  ensureDriveFolder(flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<void> {
    return this.drive.ensureDriveFolder(flow, target);
  }

  hasDriveFolder(flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<boolean> {
    return this.drive.hasDriveFolder(flow, target);
  }

  private async accountId(address: string): Promise<string> {
    const id = await this.repository.accountIdByAddress(address);
    if (id === null) throw new AliasAccountMissingError();
    return id;
  }
}
