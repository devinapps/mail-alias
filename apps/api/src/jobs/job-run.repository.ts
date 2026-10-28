import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

// Bảng job_run (migration 0009, DSN-1/CMP-13): mỗi lượt job theo lịch đã chạy xong một dòng.
// Không khóa chính, không UNIQUE (xem 0009): gọi record hai lần cho cùng mốc ghi hai dòng; việc chống trùng khi chạy bù
// là của TK-26.
@Injectable()
export class JobRunRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // scheduled_for là mốc lịch (không phải giờ bắt đầu chạy); finished_at là giờ DB lúc ghi, ngay sau khi job chạy xong.
  async record(job: string, scheduledFor: Date): Promise<void> {
    await this.pool.query('INSERT INTO job_run (job, scheduled_for, finished_at) VALUES ($1, $2, now())', [
      job,
      scheduledFor,
    ]);
  }
}
