import { Global, Inject, Module, type OnModuleInit } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { DriveClient } from '../google/drive.client';
import { GoogleAuthService } from '../google/google-auth.service';
import { JobRegistry } from '../jobs/job-registry';
import { JobsModule } from '../jobs/jobs.module';
import { AliasDriveRootRepository } from './alias-root/alias-root.repository';
import { AliasDriveRootService } from './alias-root/alias-root.service';
import { ContentController } from './content/content.controller';
import { ContentService } from './content/content.service';
import { DriveController } from './drive.controller';
import { DriveReadService } from './drive-read.service';
import { UploadSessionJob } from './upload/upload-session.job';

// PLAN-10/TK-04, DSN-3/CMP-02, CMP-04: client Drive, kho alias_drive_root và AliasDriveRootService. Toàn cục để WorkspacePreparerModule
// (bước cấp phát `drive_folder`, DSN-1/RZ-25) lấy được AliasDriveRootService. Không có GoogleAuthService (test thay Google bằng bản giả)
// thì client và service là undefined, và bước `drive_folder` dùng bản hoãn.
// PLAN-10/TK-05, DSN-3/CMP-01: controller /api/drive và DriveReadService (API-01, loadOwnItem dùng chung).
// PLAN-10/TK-10, DSN-3/CMP-06: ContentController và ContentService (API-10, API-11, API-12).
// PLAN-10/TK-09, DSN-3/DM-14: job dọn phiên tải quá 24 giờ; ở tiến trình api registry không start nên đăng ký vô hại.
@Global()
@Module({
  imports: [JobsModule],
  controllers: [DriveController, ContentController],
  providers: [
    AliasDriveRootRepository,
    DriveReadService,
    ContentService,
    {
      provide: DriveClient,
      inject: [{ token: GoogleAuthService, optional: true }],
      useFactory: (auth?: GoogleAuthService): DriveClient | undefined => (auth === undefined ? undefined : new DriveClient(auth)),
    },
    {
      provide: AliasDriveRootService,
      inject: [AliasDriveRootRepository, { token: DriveClient, optional: true }],
      useFactory: (repository: AliasDriveRootRepository, client?: DriveClient): AliasDriveRootService | undefined =>
        client === undefined ? undefined : new AliasDriveRootService(repository, client),
    },
  ],
  exports: [DriveClient, AliasDriveRootRepository, AliasDriveRootService, DriveReadService],
})
export class DriveModule implements OnModuleInit {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly registry: JobRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(new UploadSessionJob(this.pool));
  }
}
