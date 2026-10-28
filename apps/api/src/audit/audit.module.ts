import { Module } from '@nestjs/common';
import { AuditService } from './audit.service';

// DSN-1/CMP-11. Cần PG_POOL từ DbModule (toàn cục). Chưa nối vào AppModule: task nối module do PLAN sau làm.
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
