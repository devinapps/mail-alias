import { type DynamicModule, Module } from '@nestjs/common';
import type { Pool } from 'pg';
import { STAGED_FILE_CLEANER } from '../accounts/account-delete.service';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { PG_POOL } from '../db/db.module';
import { DraftsController } from './drafts.controller';
import { QuotaService } from './quota.service';
import { StagedFileCleanerImpl } from './staged-file.cleaner';
import { StagedFileRepository } from './staged-file.repository';
import { TempFileStore } from './temp-file-store';
import { UploadController } from './upload.controller';
import { UploadService } from './upload.service';

export interface TempFilesOptions {
  // Thư mục đĩa tạm (mail.temp_dir, DSN-1/RZ-64).
  tempDir: string;
}

// DSN-1/CMP-12: tệp tạm đính kèm.
@Module({})
export class TempFilesModule {
  static register({ tempDir }: TempFilesOptions): DynamicModule {
    return {
      module: TempFilesModule,
      controllers: [UploadController],
      providers: [StagedFileRepository, UploadService, { provide: QuotaService, inject: [PG_POOL], useFactory: (pool: Pool) => new QuotaService(pool) }, { provide: TempFileStore, useValue: new TempFileStore(tempDir) }],
      exports: [TempFileStore, StagedFileRepository],
    };
  }

  // PLAN-4/TK-61: bản nối vào AppModule. mail.temp_dir và limits.unsent_upload_per_alias_bytes đọc từ CONFIG lúc khởi tạo (tệp cấu hình chỉ nạp được khi ứng dụng
  // khởi động). Toàn cục để AccountsModule nhận STAGED_FILE_CLEANER (không import TempFilesModule), cổng xóa alias của PLAN-3/TK-19.
  // cleaner=false: không cấp STAGED_FILE_CLEANER (test tự cấp bản của mình, harness không để hai module toàn cục cấp cùng một token).
  static registerFromConfig({ cleaner = true }: { cleaner?: boolean } = {}): DynamicModule {
    return {
      module: TempFilesModule,
      global: true,
      controllers: [UploadController, DraftsController],
      providers: [
        StagedFileRepository,
        { provide: TempFileStore, inject: [CONFIG], useFactory: (config: AppConfig) => new TempFileStore(config.mail.temp_dir) },
        { provide: QuotaService, inject: [PG_POOL, CONFIG], useFactory: (pool: Pool, config: AppConfig) => new QuotaService(pool, config.limits.unsent_upload_per_alias_bytes) },
        UploadService,
        ...(cleaner ? [{ provide: STAGED_FILE_CLEANER, inject: [TempFileStore], useFactory: (store: TempFileStore) => new StagedFileCleanerImpl(store) }] : []),
      ],
      exports: [TempFileStore, StagedFileRepository, ...(cleaner ? [STAGED_FILE_CLEANER] : [])],
    };
  }
}
