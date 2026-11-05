import type { AliasCalendarRepository } from '../calendar/alias-calendar/alias-calendar.repository';
import type { AliasCalendarService } from '../calendar/alias-calendar/alias-calendar.service';
import type { GoogleFlow } from '../google/google-flow';
import type { DeferrableStep, WorkspacePreparer } from './workspace-preparer.port';

export class AliasAccountMissingError extends Error {
  constructor() {
    super('Không tìm thấy tài khoản alias của bước cấp phát');
    this.name = 'AliasAccountMissingError';
  }
}

// PLAN-9/TK-03, DSN-2/RZ-01: bước `calendar` của DSN-1/RZ-25 gọi Google thật qua AliasCalendarService (mạo danh hub, calendars.insert,
// INSERT alias_calendar trong khóa `cal:<account_id>`); hasCalendar đọc lại bằng calendars.get. `drive_folder` vẫn hoãn (DeferredWorkspacePreparer, truyền vào).
// PLAN-9/TK-24: chỉ `drive_folder` mang DEFERRED_NOTE (dấu để chạy bù sau); bước calendar đã gọi Google nên không mang.
export class GoogleWorkspacePreparer implements WorkspacePreparer {
  readonly deferredSteps: ReadonlySet<DeferrableStep> = new Set<DeferrableStep>(['drive_folder']);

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
