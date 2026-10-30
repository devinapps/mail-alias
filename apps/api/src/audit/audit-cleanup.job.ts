import { Inject, Injectable } from '@nestjs/common';
import { SESSION_CLOCK, type SessionClock } from '../auth/session.service';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import type { JobContext, JobDefinition } from '../jobs/job-registry';
import { AuditCleanupRepository } from './audit-cleanup.repository';

// SPEC-1/R-19, DSN-1/RZ-19: job ngày xóa bản ghi audit đủ một năm. Lịch có giờ cố định nên scheduler tính theo múi giờ công ty; chạy bù lượt lỡ (DEC-06):
// xóa muộn một ngày chỉ giữ bản ghi lâu hơn một ngày, nên chạy bù là đủ. Không chạm security_history (giữ suốt đời tài khoản, SPEC-1/R-15).
@Injectable()
export class AuditCleanupJob implements JobDefinition {
  readonly name = 'audit-cleanup';
  readonly schedule = '30 2 * * *';
  readonly catchUp = true;

  constructor(
    private readonly repository: AuditCleanupRepository,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async run({ logger }: JobContext): Promise<void> {
    const deleted = await this.repository.deleteExpired(this.clock.now(), this.config.company.timezone);
    logger.info({ deleted }, 'Đã dọn bản ghi audit đủ một năm');
  }
}
