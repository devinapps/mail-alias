import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import type { JobContext, JobDefinition } from '../jobs/job-registry';
import { LOGIN_THROTTLE_OPTIONS, type LoginThrottleOptions } from './login-throttle.service';
import { SESSION_CLOCK, type SessionClock } from './session.service';

// Khe của PLAN-2/TK-06: login_failure, login_lock và login_account_reset chỉ lớn lên nếu không dọn. Mọi dòng bị xóa ở đây đều không còn được đếm nữa
// nên kết quả khóa tạm không đổi: lần thất bại chỉ được đếm khi at > t - cửa sổ, khóa chỉ có hiệu lực khi t < locked_until, mốc đặt lại chỉ có tác dụng khi
// lớn hơn t - cửa sổ, với t là đồng hồ app của lượt đăng nhập. Lập luận đó đúng khi mọi tiến trình dùng cùng một đồng hồ; BUFFER_MS chừa chỗ cho đồng hồ của
// worker nhanh hơn đồng hồ api vài chục giây.
// Đệm an toàn về đồng hồ: chỉ xóa dòng cũ hơn cửa sổ (hoặc đã hết hạn) cộng thêm chừng này.
const BUFFER_MS = 60_000;

@Injectable()
export class LoginThrottleCleanupJob implements JobDefinition {
  readonly name = 'login-throttle-cleanup';
  // Không có giờ cố định (trường giờ là `*`) nên scheduler tính theo UTC; lượt lỡ không cần chạy bù, lượt sau dọn luôn.
  readonly schedule = '10 * * * *';
  readonly catchUp = false;

  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    @Inject(LOGIN_THROTTLE_OPTIONS) private readonly options: LoginThrottleOptions,
  ) {}

  async run({ logger }: JobContext): Promise<void> {
    const now = this.clock.now();
    const cutoff = new Date(now.getTime() - this.options.windowSeconds * 1000 - BUFFER_MS);
    const failures = await this.pool.query('DELETE FROM login_failure WHERE at <= $1', [cutoff]);
    const locks = await this.pool.query('DELETE FROM login_lock WHERE locked_until <= $1', [new Date(now.getTime() - BUFFER_MS)]);
    const resets = await this.pool.query('DELETE FROM login_account_reset WHERE reset_at <= $1', [cutoff]);
    logger.info({ failures: failures.rowCount, locks: locks.rowCount, resets: resets.rowCount }, 'Đã dọn bảng khóa tạm đăng nhập');
  }
}
