import { Inject, Injectable } from '@nestjs/common';
import type { JobContext, JobDefinition } from '../jobs/job-registry';
import { SessionRepository } from './session.repository';
import { SESSION_CLOCK, type SessionClock } from './session.service';

// DSN-1/RZ-05, SPEC-1/R-05: mỗi giờ xóa phiên `expires_at <= now()`, bảo đảm không còn trong kho quá 24 giờ sau hạn.
// Lịch `0 * * * *` không có giờ cố định nên scheduler tính theo UTC (scheduleTimezone), mốc 08:00:00 UTC là một mốc chạy.
@Injectable()
export class SessionCleanupJob implements JobDefinition {
  readonly name = 'session-cleanup';
  readonly schedule = '0 * * * *';
  // Phiên hết hạn không bao giờ được nhận (guard kiểm expires_at), nên lượt lỡ không cần chạy bù: lượt kế dọn luôn.
  readonly catchUp = false;

  constructor(
    private readonly repository: SessionRepository,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
  ) {}

  async run({ logger }: JobContext): Promise<void> {
    const deleted = await this.repository.deleteExpired(this.clock.now());
    logger.info({ deleted }, 'Đã dọn phiên hết hạn');
  }
}
