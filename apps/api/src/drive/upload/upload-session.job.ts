import type { Pool } from 'pg';
import type { JobContext, JobDefinition } from '../../jobs/job-registry';
import { UploadSessionRepository } from './upload-session.repository';

// DSN-3/DM-14: mỗi giờ đánh `failed` các phiên tải open quá 24 giờ để chúng thôi giữ chỗ hạn mức (SPEC-9/R-08).
export class UploadSessionJob implements JobDefinition {
  readonly name = 'drive-upload-session-cleanup';
  readonly schedule = '0 * * * *';
  // Phiên quá 24 giờ đã không còn tính vào hạn mức (truy vấn lọc theo created_at), nên lượt lỡ không cần chạy bù.
  readonly catchUp = false;
  private readonly sessions: UploadSessionRepository;

  constructor(pool: Pool) {
    this.sessions = new UploadSessionRepository(pool);
  }

  async run({ logger }: JobContext): Promise<void> {
    const expired = await this.sessions.expire();
    logger.info({ expired }, 'Đã dọn phiên tải Drive quá 24 giờ');
  }
}
