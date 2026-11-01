import { type DynamicModule, Module } from '@nestjs/common';
import { StagedFileRepository } from './staged-file.repository';
import { TempFileStore } from './temp-file-store';
import { UploadController } from './upload.controller';
import { UploadService } from './upload.service';

export interface TempFilesOptions {
  // Thư mục đĩa tạm (mail.temp_dir, DSN-1/RZ-64).
  tempDir: string;
}

// DSN-1/CMP-12: tệp tạm đính kèm. Nối vào AppModule thuộc task khác (ngoài Files của TK-38).
@Module({})
export class TempFilesModule {
  static register({ tempDir }: TempFilesOptions): DynamicModule {
    return {
      module: TempFilesModule,
      controllers: [UploadController],
      providers: [StagedFileRepository, UploadService, { provide: TempFileStore, useValue: new TempFileStore(tempDir) }],
      exports: [TempFileStore, StagedFileRepository],
    };
  }
}
