import { Controller, Get, Inject, Param } from '@nestjs/common';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { ProvisioningStepRepository } from './provisioning-step.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StepListItem {
  step: string;
  status: string;
  error: string | null;
  first_call_at: Date | null;
}

// DSN-1/API-34, SPEC-2/R-04, SPEC-2/DF-05: kết quả từng bước của một alias. Route chỉ đọc nên không gắn @AuditAction.
@Roles('admin')
@Controller('api/admin/aliases')
export class StepsController {
  constructor(@Inject(ProvisioningStepRepository) private readonly steps: ProvisioningStepRepository) {}

  @Get(':id/steps')
  async list(@Param('id') id: string): Promise<{ steps: StepListItem[] }> {
    if (!UUID.test(id) || !(await this.steps.accountExists(id))) throw new AppError(ErrorCode.NOT_FOUND, 404);
    const rows = await this.steps.list(id);
    return { steps: rows.map((row) => ({ step: row.step, status: row.status, error: row.error_text, first_call_at: row.first_call_at })) };
  }
}
