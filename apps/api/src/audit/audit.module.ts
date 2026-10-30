import { Module } from '@nestjs/common';
import { ConfigModule } from '../common/config/config.module';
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
