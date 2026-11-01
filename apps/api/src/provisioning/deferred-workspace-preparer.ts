import { Global, Logger, Module } from '@nestjs/common';
import type { GoogleFlow } from '../google/google-flow';
import { WORKSPACE_PREPARER, type WorkspacePreparer } from './workspace-preparer.port';

// PLAN-3/TK-54, SPEC-2/R-04, SPEC-2/AC-12: lịch và thư mục của alias nằm ngoài MVP (owner, 2026-11-01), nên hai bước `calendar` và `drive_folder` ghi `done`
// mà KHÔNG gọi Google. Lệch SPEC-2/AC-12 ("lịch và thư mục có trước lần đăng nhập đầu") là có chủ đích; mỗi lần bỏ qua có log warn "chưa thực hiện".
// has* trả true vì bước dùng confirmWithReadBack: trả false thì bước chờ 10 phút rồi thất bại và alias không bao giờ lên enabled.
export class DeferredWorkspacePreparer implements WorkspacePreparer {
  readonly deferred = true;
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

// Một chỗ duy nhất cấp WORKSPACE_PREPARER cho production: khi có bản gọi Google thật (Lịch và Drive), đổi `useFactory` ở đây (hay bỏ module này).
// Module toàn cục để AccountsModule (AliasProvisioningService, AliasResendService) lấy được token qua DI như các client Google.
@Global()
@Module({
  providers: [{ provide: WORKSPACE_PREPARER, useFactory: (): WorkspacePreparer => new DeferredWorkspacePreparer() }],
  exports: [WORKSPACE_PREPARER],
})
export class WorkspacePreparerModule {}
