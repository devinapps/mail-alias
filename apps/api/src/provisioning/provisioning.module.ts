import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { DbModule } from '../db/db.module';
import { HubAdminService } from './hub-admin.service';
import { HubLoadReader } from './hub-load.reader';
import { HubRepository } from './hub.repository';
import { HubsController } from './hubs.controller';

// DSN-1/CMP-04: hub và cấp phát. DirectoryClient (GoogleModule, PLAN-3/TK-51) do module chủ cấp qua DI; module này không dựng client Google.
// Chưa nối vào AppModule: nối khi TK-51 đưa Google vào ứng dụng đang chạy.
@Module({
  imports: [DbModule, AuditModule],
  controllers: [HubsController],
  providers: [HubRepository, HubLoadReader, HubAdminService],
  exports: [HubRepository, HubLoadReader],
})
export class ProvisioningModule {}
