import { Body, Controller, HttpCode, Inject, Optional, Param, Post } from '@nestjs/common';
import { Allow } from 'class-validator';
import { AuditAction } from '../../audit/audit-action.decorator';
import { AppError } from '../../common/errors/error-codes';
import { Roles } from '../../common/guards/roles.guard';
import { UpgradeService, type UpgradePlanItem } from './upgrade.service';

// DSN-1/API-53, API-54: {addresses[]}; UpgradeService kiểm giá trị, DTO chỉ khai tên trường cho ValidationPipe toàn cục.
class UpgradeDto {
  @Allow()
  addresses?: unknown;
}

// SPEC-2/P-11, SPEC-1/R-16: @Roles('admin'), alias nhận 403.
@Roles('admin')
@Controller('api/admin/upgrades')
export class UpgradeController {
  // Chưa có provider (cần Google) thì route trả 501, không ghi gì.
  constructor(@Optional() @Inject(UpgradeService) private readonly upgrades?: UpgradeService) {}

  // DSN-1/API-53: chạy thử chỉ đọc. Không ghi gì nên không gắn @AuditAction.
  @Post('preview')
  @HttpCode(200)
  async preview(@Body() body: UpgradeDto): Promise<{ items: UpgradePlanItem[] }> {
    return this.service().preview(body);
  }

  // DSN-1/API-54, SPEC-2/R-23: 202 {job_id} và chạy nền.
  @Post()
  @HttpCode(202)
  @AuditAction('upgrade_plain_alias')
  async start(@Body() body: UpgradeDto): Promise<{ job_id: string }> {
    return { job_id: await this.service().start(body) };
  }

  // DSN-1/API-55, SPEC-2/R-23: rollback khôi phục plain alias.
  @Post(':address/rollback')
  @HttpCode(200)
  @AuditAction('rollback_upgrade', { target: (request) => (request.params as { address?: string } | undefined)?.address })
  async rollback(@Param('address') address: string): Promise<{ address: string }> {
    await this.service().rollback(address);
    return { address: address.trim().toLowerCase() };
  }

  private service(): UpgradeService {
    if (this.upgrades === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
    return this.upgrades;
  }
}
