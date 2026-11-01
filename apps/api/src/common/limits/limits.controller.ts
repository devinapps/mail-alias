import { Controller, Get, Inject } from '@nestjs/common';
import { CONFIG } from '../config/config.module';
import type { AppConfig } from '../config/config.schema';

// DSN-1/API-91: bốn giới hạn byte đọc từ cùng khóa `limits.*` của backend (DM-38..DM-41); 401 do SessionGuard toàn cục.
@Controller('api/config')
export class LimitsController {
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  // SPEC-4/R-08
  @Get('limits')
  limits() {
    const { limits } = this.config;
    return {
      attachmentPerMailBytes: limits.attachment_per_mail_bytes,
      driveUploadBytes: limits.drive_upload_bytes,
      unsentUploadPerAliasBytes: limits.unsent_upload_per_alias_bytes,
      driveQuotaPerAliasBytes: limits.drive_quota_per_alias_bytes,
    };
  }
}
