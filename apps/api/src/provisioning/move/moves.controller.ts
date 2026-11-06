import { Body, Controller, HttpCode, Inject, Optional, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AuditAction } from '../../audit/audit-action.decorator';
import { AppError } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { AdminJobRepository } from '../admin-job.repository';
import { MovePlanService, type MovePlan } from './move-plan.service';
import { MoveRunner } from './move-runner';

// DSN-1/API-46, API-47: {account_ids[], target_hub_id}; MovePlanService kiểm giá trị, DTO chỉ khai tên trường cho ValidationPipe toàn cục.
class MoveDto {
  @Allow()
  account_ids?: unknown;

  @Allow()
  target_hub_id?: unknown;
}

// SPEC-2/P-10, SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/moves')
export class MovesController {
  constructor(
    // Chưa có provider (cần Google, cổng chép) thì route trả 501, không ghi gì.
    @Optional() @Inject(MovePlanService) private readonly plan?: MovePlanService,
    @Optional() @Inject(MoveRunner) private readonly runner?: MoveRunner,
    @Optional() @Inject(AdminJobRepository) private readonly jobs?: AdminJobRepository,
  ) {}

  // DSN-1/API-46, DSN-1/RZ-42: chạy thử chỉ đọc. Không ghi gì nên không gắn @AuditAction.
  @Post('preview')
  @HttpCode(200)
  async preview(@Body() body: MoveDto): Promise<MovePlan> {
    if (this.plan === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return (await this.plan.preview(body)).plan;
  }

  // DSN-1/API-47, SPEC-2/R-23: kiểm như chạy thử (SPEC-2/R-19: thiếu chỗ thì từ chối toàn bộ trước khi ghi), rồi 202 {job_id} và chạy nền.
  @Post()
  @HttpCode(202)
  @AuditAction('move_aliases', { target: (request) => (request.body as { target_hub_id?: unknown } | undefined)?.target_hub_id as string | undefined })
  async start(@Body() body: MoveDto): Promise<{ job_id: string }> {
    if (this.plan === undefined || this.runner === undefined || this.jobs === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    const { plan, target } = await this.plan.preview(body);
    const ids = plan.items.map((item) => item.account_id);
    const jobId = await this.jobs.create('move', target.id, ids);
    void this.runner.run(jobId, ids, target);
    return { job_id: jobId };
  }
}
