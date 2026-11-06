import { Global, Logger, Module } from '@nestjs/common';
import { AliasCalendarRepository } from '../calendar/alias-calendar/alias-calendar.repository';
import { AliasCalendarService } from '../calendar/alias-calendar/alias-calendar.service';
import { AliasDriveRootService } from '../drive/alias-root/alias-root.service';
import type { GoogleFlow } from '../google/google-flow';
import { GoogleWorkspacePreparer } from './google-workspace-preparer';
import { WORKSPACE_PREPARER, type DeferrableStep, type WorkspacePreparer } from './workspace-preparer.port';

// PLAN-3/TK-54, SPEC-2/R-04, SPEC-2/AC-12: lịch và thư mục của alias nằm ngoài MVP (owner, 2026-11-01), nên hai bước `calendar` và `drive_folder` ghi `done`
// mà KHÔNG gọi Google. Lệch SPEC-2/AC-12 ("lịch và thư mục có trước lần đăng nhập đầu") là có chủ đích; mỗi lần bỏ qua có log warn "chưa thực hiện".
// has* trả true vì bước dùng confirmWithReadBack: trả false thì bước chờ 10 phút rồi thất bại và alias không bao giờ lên enabled.
export class DeferredWorkspacePreparer implements WorkspacePreparer {
  // PLAN-9/TK-24: hoãn cả hai bước.
  readonly deferredSteps: ReadonlySet<DeferrableStep> = new Set<DeferrableStep>(['calendar', 'drive_folder']);
  private readonly logger = new Logger(DeferredWorkspacePreparer.name);

  async ensureCalendar(_flow: GoogleFlow, _target: { address: string; hubAddress: string }): Promise<void> {
    this.logger.warn('Bước calendar chưa thực hiện (hoãn cho MVP), ghi done mà không gọi Google');
  }
  async hasCalendar(_flow: GoogleFlow, _target: { address: string; hubAddress: string }): Promise<boolean> {
    return true;
  }
  async ensureDriveFolder(_flow: GoogleFlow, _target: { address: string; hubAddress: string }): Promise<void> {
    this.logger.warn('Bước drive_folder chưa thực hiện (hoãn cho MVP), ghi done mà không gọi Google');
  }
  async hasDriveFolder(_flow: GoogleFlow, _target: { address: string; hubAddress: string }): Promise<boolean> {
    return true;
  }
}

// Một chỗ duy nhất cấp WORKSPACE_PREPARER cho production. PLAN-9/TK-03: có AliasCalendarService (CalendarModule toàn cục, Google thật) thì bước
// `calendar` gọi Google qua GoogleWorkspacePreparer (DSN-2/RZ-01), `drive_folder` vẫn hoãn; không có thì cả hai bước hoãn như trước.
// Module toàn cục để AccountsModule (AliasProvisioningService, AliasResendService) lấy được token qua DI như các client Google.
@Global()
@Module({
  providers: [
    {
      provide: WORKSPACE_PREPARER,
      inject: [
        { token: AliasCalendarRepository, optional: true },
        { token: AliasCalendarService, optional: true },
        { token: AliasDriveRootService, optional: true },
      ],
      // PLAN-10/TK-04: có AliasDriveRootService (DriveModule) thì bước `drive_folder` gọi Google thật (DSN-3/RZ-01), không thì vẫn hoãn.
      useFactory: (repository?: AliasCalendarRepository, calendars?: AliasCalendarService, drive?: AliasDriveRootService): WorkspacePreparer =>
        repository !== undefined && calendars !== undefined
          ? new GoogleWorkspacePreparer(repository, calendars, drive ?? new DeferredWorkspacePreparer())
          : new DeferredWorkspacePreparer(),
    },
  ],
  exports: [WORKSPACE_PREPARER],
})
export class WorkspacePreparerModule {}
