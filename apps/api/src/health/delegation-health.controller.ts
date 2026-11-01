import { Controller, HttpCode, Post } from '@nestjs/common';
import { AuditAction } from '../audit/audit-action.decorator';
import { AppError } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { DelegationCheckService } from './delegation-check.service';
import { HubReachabilityService } from './hub-reachability.service';

const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';

export interface DelegationHealthResponse {
  results: { subject: string; scope: string; ok: boolean; explanation: string | null }[];
}

// DSN-1/API-58, SPEC-2/P-06, SPEC-2/R-16: chạy health check delegation theo yêu cầu. SPEC-1/R-16: @Roles('admin'), alias nhận 403.
// Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh bị từ chối.
@Roles('admin')
@Controller('api/admin/health')
export class DelegationHealthController {
  constructor(
    private readonly service: DelegationCheckService,
    private readonly reachability: HubReachabilityService,
  ) {}

  @Post('delegation')
  @HttpCode(200)
  @AuditAction('delegation_health_check')
  async run(): Promise<DelegationHealthResponse> {
    // Google chưa nối vào ứng dụng (PLAN-3/TK-51): không có gì để kiểm.
    if (!this.service.available) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
    const { results } = await this.service.run();
    // SPEC-2/R-16, DSN-1/RZ-37: cùng hàm với job 02:00, nguồn 'manual'; ghi hay gỡ dấu hub không truy cập được (SPEC-2/AC-136, AC-146).
    await this.reachability.applyDelegationResults('manual', results);
    // Đúng bốn trường của API-58; hubId và kind chỉ dành cho người gọi trong tiến trình.
    return { results: results.map(({ subject, scope, ok, explanation }) => ({ subject, scope, ok, explanation })) };
  }
}
