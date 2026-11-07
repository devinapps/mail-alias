import { Body, Controller, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AuditAction } from '../../audit/audit-action.decorator';
import { AppError } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { ConvertToAliasService, type ConversionStep } from './convert-to-alias.service';

// DSN-1/API-49..51: ConvertToAliasService kiểm giá trị; DTO chỉ khai tên trường cho ValidationPipe toàn cục.
class ConvertDto {
  @Allow()
  employee_address?: unknown;
  @Allow()
  target_hub_id?: unknown;
  @Allow()
  display_name?: unknown;
  @Allow()
  password?: unknown;
  // DSN-1/API-50, SPEC-2/R-18: id thư lỗi admin chấp nhận bỏ khi chạy lại.
  @Allow()
  accepted_message_ids?: unknown;
}

class DeleteOldAccountDto {
  @Allow()
  confirm_file_ownership_warning?: unknown;
}

// SPEC-2/P-09, SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/conversions')
export class ConversionsController {
  // Chưa có provider (cần Google) thì route trả 501, không ghi gì.
  constructor(@Optional() @Inject(ConvertToAliasService) private readonly conversions?: ConvertToAliasService) {}

  // DSN-1/API-49: chạy thử chỉ đọc. Không ghi gì nên không gắn @AuditAction.
  @Post('to-alias/preview')
  @HttpCode(200)
  async preview(@Body() body: ConvertDto): Promise<{ steps: ConversionStep[]; ok: boolean }> {
    return this.service().preview(body);
  }

  // DSN-1/API-50, SPEC-2/R-23: 202 {job_id} và chạy nền.
  @Post('to-alias')
  @HttpCode(202)
  @AuditAction('convert_to_alias', { target: (request) => stringOrUndefined((request.body as { employee_address?: unknown } | undefined)?.employee_address) })
  async start(@Body() body: ConvertDto): Promise<{ job_id: string }> {
    return { job_id: await this.service().start(body) };
  }

  // DSN-1/API-51, SPEC-2/R-23: xóa tài khoản nhân viên cũ, bước riêng.
  @Post(':job_id/delete-old-account')
  @HttpCode(200)
  @AuditAction('delete_old_employee_account', { target: (request) => (request.params as { job_id?: string } | undefined)?.job_id })
  async deleteOldAccount(@Param('job_id') jobId: string, @Body() body: DeleteOldAccountDto): Promise<Record<string, never>> {
    await this.service().deleteOldAccount(jobId, body);
    return {};
  }

  private service(): ConvertToAliasService {
    if (this.conversions === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return this.conversions;
  }
}

const stringOrUndefined = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
