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
// INSERT alias_calendar trong khóa `cal:<account_id>`); hasCalendar đọc lại bằng calendars.get.
// PLAN-10/TK-04, DSN-3/RZ-01: `drive_folder` đi qua `drive` truyền vào; AliasDriveRootService gọi Google thật (SPEC-9/R-01), nên tập hoãn rỗng.
// `drive` vẫn có thể là bản hoãn (khai deferredSteps gồm drive_folder) thì bước drive_folder mang DEFERRED_NOTE như PLAN-9/TK-24.
export class GoogleWorkspacePreparer implements WorkspacePreparer {
  readonly deferredSteps: ReadonlySet<DeferrableStep>;

  constructor(
    private readonly repository: AliasCalendarRepository,
    private readonly calendars: AliasCalendarService,
    // AliasDriveRootService (Google thật) hoặc bản hoãn DeferredWorkspacePreparer.
    private readonly drive: Pick<WorkspacePreparer, 'ensureDriveFolder' | 'hasDriveFolder' | 'deferredSteps'>,
  ) {
    this.deferredSteps = new Set<DeferrableStep>(drive.deferredSteps?.has('drive_folder') === true ? ['drive_folder'] : []);
  }

  async ensureCalendar(_flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<void> {
    // SPEC-8/R-01, SPEC-8/R-14: một lịch mỗi alias, múi giờ công ty.
    await this.calendars.ensure(await this.accountId(target.address));
  }

  async hasCalendar(_flow: GoogleFlow, target: { address: string; hubAddress: string }): Promise<boolean> {
    return this.calendars.exists(await this.accountId(target.address));
  }

  // SPEC-9/R-01: một thư mục gốc mỗi alias, tạo lúc cấp phát.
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
