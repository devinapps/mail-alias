import type { Pool } from 'pg';
import type { JobContext, JobDefinition } from '../jobs/job-registry';
import { StagedFileRepository } from './staged-file.repository';
import { TempFileStore } from './temp-file-store';

// SPEC-3/R-20, AC-46, DSN-1/DEC-21, RZ-64: mỗi 1 phút xóa bản tạm không dùng quá 59 phút (dòng staged_file và byte trên đĩa).
// Lượt lỡ không cần bù: lượt sau quét cùng điều kiện. Job chưa đăng ký vào worker (mail-jobs.module.ts ngoài Files của PLAN-4/TK-42).
export class TempFileCleanupJob implements JobDefinition {
  readonly name = 'temp-file-cleanup';
  readonly schedule = '* * * * *';
  readonly catchUp = false;

  private readonly repository: StagedFileRepository;
  // Chỉ dùng remove theo disk_path đã lưu nên không cần thư mục tạm.
  private readonly store = new TempFileStore('');

  constructor(pool: Pool) {
    this.repository = new StagedFileRepository(pool);
  }

  async run(_context: JobContext): Promise<void> {
    await this.cleanup(new Date());
  }

  // Trả số bản đã xóa. `now` truyền vào để test dùng đồng hồ giả lập.
  async cleanup(now: Date): Promise<number> {
    const paths = await this.repository.deleteExpired(now);
    await Promise.all(paths.map((path) => this.store.remove(path)));
    return paths.length;
  }
}
