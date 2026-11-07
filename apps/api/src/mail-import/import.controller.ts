import { Body, Controller, Get, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { Roles } from '../common/guards/roles.guard';
import { CutoverService, type CutoverStep } from './cutover.service';
import { ImportDryRunService } from './import-dry-run.service';
import { ImportRunRepository, type ImportRunView } from './import-run.repository';

// DSN-1/API-82: ImportDryRunService kiểm giá trị; DTO chỉ khai tên trường cho ValidationPipe toàn cục.
class ImportDto {
  @Allow()
  source_mailbox?: unknown;
  @Allow()
  target_alias_id?: unknown;
  @Allow()
  dry_run?: unknown;
}

// SPEC-3/P-08: chỉ admin chép mail; alias nhận 403.
@Roles('admin')
@Controller('api/admin/imports')
export class ImportController {
  constructor(
    @Optional() @Inject(ImportDryRunService) private readonly dryRun?: ImportDryRunService,
    @Optional() @Inject(ImportRunRepository) private readonly runs?: ImportRunRepository,
    // DSN-1/API-84: cổng các bước Google nối ở PLAN hub, alias (Notes của PLAN-4); chưa nối thì 501.
    @Optional() @Inject(CutoverService) private readonly cutovers?: CutoverService,
  ) {}

  // DSN-1/API-82. Chạy thử chỉ đọc nguồn nên không gắn @AuditAction.
  @Post()
  @HttpCode(201)
  async start(@Body() body: ImportDto): Promise<{ import_run_id: string }> {
    if (this.dryRun === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return { import_run_id: await this.dryRun.start(body) };
  }

  // DSN-1/API-83: chỉ số đếm, không tiêu đề hay người gửi (SPEC-3/R-26).
  @Get(':runId')
  async get(@Param('runId') runId: string): Promise<ImportRunView> {
    if (this.runs === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    const run = await this.runs.find(runId);
    if (run === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    return run;
  }

  // DSN-1/API-84, SPEC-3/R-27: chuyển địa chỉ theo thứ tự; trả trạng thái từng bước.
  @Post(':runId/cutover')
  @HttpCode(200)
  async cutover(@Param('runId') runId: string): Promise<{ steps: CutoverStep[] }> {
    if (this.cutovers === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return this.cutovers.run(runId);
  }
}
