import { Injectable } from '@nestjs/common';
import { DelegationCheckService } from '../health/delegation-check.service';
import { HubReachabilityService } from '../health/hub-reachability.service';
import type { JobContext, JobDefinition } from './job-registry';

// SPEC-2/R-16, SPEC-2/AC-110, DSN-1/RZ-37: health check delegation hằng ngày lúc 02:00 giờ công ty, rồi ghi dấu hub không truy cập được bằng cùng hàm với
// lượt chạy tay (nguồn 'auto' để chuỗi lỗi Gmail đếm chung). Chạy bù lượt lỡ lúc khởi động (DEC-06).
@Injectable()
export class DelegationHealthJob implements JobDefinition {
  readonly name = 'delegation-health';
  readonly schedule = '0 2 * * *';
  readonly catchUp = true;

  constructor(
    private readonly check: DelegationCheckService,
    private readonly reachability: HubReachabilityService,
  ) {}

  async run({ logger }: JobContext): Promise<void> {
    // Google chưa nối (PLAN-3/TK-51): lỗi để không ghi job_run, lượt này còn được chạy bù khi đã nối.
    if (!this.check.available) throw new Error('Google chưa được nối, không chạy được health check delegation');
    const { results } = await this.check.run();
    await this.reachability.applyDelegationResults('auto', results);
    logger.info({ failed: results.filter((result) => !result.ok).length, total: results.length }, 'Đã kiểm delegation hằng ngày');
  }
}
