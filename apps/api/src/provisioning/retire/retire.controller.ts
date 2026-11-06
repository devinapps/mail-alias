import { Body, Controller, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AuditAction } from '../../audit/audit-action.decorator';
import { AppError } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { AdminJobRepository } from '../admin-job.repository';
import { RetirePlanService, type RetirePlan } from './retire-plan.service';
import { RetireRunner } from './retire-runner';

// DSN-1/API-45: {assignments: [{account_id, target_hub_id}]}; RetirePlanService kiểm giá trị, DTO chỉ khai tên trường cho ValidationPipe toàn cục.
class RetireDto {
  @Allow()
  assignments?: unknown;
}

// SPEC-2/P-13, SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/hubs')
export class RetireController {
  constructor(
    // Chưa có provider (cần Google, cổng chép) thì route trả 501, không ghi gì.
    @Optional() @Inject(RetirePlanService) private readonly plan?: RetirePlanService,
    @Optional() @Inject(RetireRunner) private readonly runner?: RetireRunner,
    @Optional() @Inject(AdminJobRepository) private readonly jobs?: AdminJobRepository,
  ) {}

  // DSN-1/API-44, DSN-1/RZ-42: chạy thử chỉ đọc. Không ghi gì nên không gắn @AuditAction.
  @Post(':id/retire/preview')
  @HttpCode(200)
  async preview(@Param('id') id: string): Promise<RetirePlan> {
    if (this.plan === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return this.plan.preview(id);
  }

  // DSN-1/API-45, SPEC-2/R-21: kiểm như chạy thử (từ chối toàn bộ trước khi ghi), đặt retiring, rồi 202 {job_id} và chạy nền.
  @Post(':id/retire')
  @HttpCode(202)
  @AuditAction('retire_hub', { target: (request) => (request.params as { id?: string } | undefined)?.id })
  async start(@Param('id') id: string, @Body() body: RetireDto): Promise<{ job_id: string }> {
    if (this.plan === undefined || this.runner === undefined || this.jobs === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    const { hub, assignments } = await this.plan.assignments(id, body);
    await this.runner.begin(hub.id);
    // Bảng admin_job chỉ có kind 'move' (0044); job retire ghi kind này với target_hub_id là hub đang retire.
    const jobId = await this.jobs.create('move', hub.id, assignments.map((item) => item.account_id));
    void this.runner.run(jobId, hub.id, assignments);
    return { job_id: jobId };
  }
}
