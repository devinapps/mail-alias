import { Inject, Module, type OnApplicationShutdown, type OnModuleInit, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { ClockModule } from '../common/clock.module';
import { ConfigModule } from '../common/config/config.module';
import { createLogger } from '../common/logging/logger';
import { createPool } from '../db/pool';
import { JobRegistry } from '../jobs/job-registry';
import { JobsModule } from '../jobs/jobs.module';
import { AuditCleanupJob } from './audit-cleanup.job';
import { AUDIT_CLEANUP_DATABASE_URL_ENV, AUDIT_CLEANUP_POOL, AuditCleanupRepository } from './audit-cleanup.repository';
import { AuditController } from './audit.controller';
import { AuditQueryService } from './audit-query.service';
import { AuditService } from './audit.service';

// DSN-1/CMP-11. Cần PG_POOL từ DbModule (toàn cục).
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}

// SPEC-1/R-19, DSN-1/API-11: xem nhật ký audit (GET /api/admin/audit). Tách khỏi AuditModule vì cần cấu hình (múi giờ công ty) mà AuditModule
// đứng riêng (ghi audit) thì không. AuthModule nhập module này nên route có trong AppModule.
@Module({
  imports: [ConfigModule],
  controllers: [AuditController],
  providers: [AuditQueryService],
})
export class AuditAdminModule {}

// SPEC-1/R-19, DSN-1/RZ-19: job ngày dọn audit đủ một năm, chạy bằng role dọn audit (kết nối riêng, AUDIT_CLEANUP_DATABASE_URL). Thiếu biến thì không có pool và
// job không được đăng ký (log cảnh báo), thay vì chạy bằng role của api vốn không có quyền DELETE. Nạp vào gốc của worker (WorkerModule).
@Module({
  imports: [ClockModule, ConfigModule, JobsModule],
  providers: [
    {
      provide: AUDIT_CLEANUP_POOL,
      useFactory: () => {
        const url = process.env[AUDIT_CLEANUP_DATABASE_URL_ENV];
        return url ? createPool(url) : undefined;
      },
    },
    AuditCleanupRepository,
    AuditCleanupJob,
  ],
})
export class AuditJobsModule implements OnModuleInit, OnApplicationShutdown {
  constructor(
    private readonly job: AuditCleanupJob,
    private readonly registry: JobRegistry,
    @Optional() @Inject(AUDIT_CLEANUP_POOL) private readonly pool?: Pool,
  ) {}

  // Pool của role dọn audit do module này tạo nên module này đóng (DbModule chỉ đóng pool của nó).
  async onApplicationShutdown(): Promise<void> {
    await this.pool?.end();
  }

  onModuleInit(): void {
    if (this.pool === undefined) {
      createLogger().child({ component: 'audit-cleanup' }).warn(`Thiếu ${AUDIT_CLEANUP_DATABASE_URL_ENV}: job dọn audit không được đăng ký`);
      return;
    }
    this.registry.register(this.job);
  }
}
