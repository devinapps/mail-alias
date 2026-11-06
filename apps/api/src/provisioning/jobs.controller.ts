import { Controller, Get, Inject, Optional, Param } from '@nestjs/common';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { AdminJobRepository, type JobView } from './admin-job.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// DSN-1/API-48: kết quả job hàng loạt từng mục. Chỉ đọc nên không gắn @AuditAction. SPEC-2/P-10: admin.
@Roles('admin')
@Controller('api/admin/jobs')
export class JobsController {
  constructor(@Optional() @Inject(AdminJobRepository) private readonly jobs?: AdminJobRepository) {}

  @Get(':id')
  async get(@Param('id') id: string): Promise<JobView> {
    if (this.jobs === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    const job = UUID.test(id) ? await this.jobs.find(id) : undefined;
    if (job === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    return job;
  }
}
