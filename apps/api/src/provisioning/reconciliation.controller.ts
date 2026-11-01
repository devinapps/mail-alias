import { Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { AuditAction } from '../audit/audit-action.decorator';
import { AuditModule } from '../audit/audit.module';
import { Roles } from '../common/guards/roles.guard';
import { DbModule } from '../db/db.module';
import { ProvisioningModule } from './provisioning.module';
import { ReconciliationService, type ReconciliationReport } from './reconciliation.service';

// DSN-1/API-59 (xem và chạy), SPEC-2/P-07, SPEC-1/R-16: chỉ admin. Xác nhận (acknowledge) thuộc PLAN-3/TK-33.
@Roles('admin')
@Controller('api/admin/reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Get()
  latest(): Promise<ReconciliationReport> {
    return this.reconciliation.latest();
  }

  // 202 {run_id}: lượt đã ghi xong khi trả lời. SPEC-2/R-23: audit do decorator ghi.
  @Post('run')
  @HttpCode(202)
  @AuditAction('reconciliation_run')
  async run(): Promise<{ run_id: string }> {
    return { run_id: await this.reconciliation.run('manual') };
  }
}

// Module đủ để nối vào AppModule khi nối ProvisioningModule (provisioning.module.ts ngoài Files của TK-32). AlertSender là @Optional: module chủ phải cấp nó.
@Module({
  imports: [DbModule, AuditModule, ProvisioningModule],
  controllers: [ReconciliationController],
  providers: [ReconciliationService],
  exports: [ReconciliationService],
})
export class ReconciliationModule {}
