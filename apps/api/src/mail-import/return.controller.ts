import { Controller, Get, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { AppError } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { ReturnStepsService, type ReturnStatus } from './return-steps.service';
import { ReturnToMailboxService } from './return-to-mailbox.service';

// SPEC-3/P-08: chỉ admin đưa alias trở lại hộp thư thật; alias nhận 403.
@Roles('admin')
@Controller('api/admin/aliases')
export class ReturnController {
  constructor(
    @Optional() @Inject(ReturnToMailboxService) private readonly returns?: ReturnToMailboxService,
    @Optional() @Inject(ReturnStepsService) private readonly steps?: ReturnStepsService,
  ) {}

  // DSN-1/API-86, SPEC-3/R-32: trả id của lượt chạy (import_run kind return_to_mailbox).
  @Post(':aliasId/return-to-mailbox')
  @HttpCode(201)
  async start(@Param('aliasId') aliasId: string): Promise<{ import_run_id: string }> {
    if (this.returns === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return { import_run_id: await this.returns.start(aliasId) };
  }

  // DSN-1/API-87: trạng thái từng bước (chép, gỡ alias, đổi tên hoặc tạo tài khoản, chép bù) kèm thời điểm, số đếm.
  @Get(':aliasId/return-to-mailbox/:runId')
  async status(@Param('aliasId') aliasId: string, @Param('runId') runId: string): Promise<ReturnStatus> {
    if (this.steps === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return this.steps.status(aliasId, runId);
  }
}
