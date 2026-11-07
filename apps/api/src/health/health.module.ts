import { Module } from '@nestjs/common';
import { AlertIncidentModule } from '../alerts/alerts.module';
import { AuditModule } from '../audit/audit.module';
import { ClockModule } from '../common/clock.module';
import { createLogger } from '../common/logging/logger';
import { DelegationCheckService, DelegationIncidentRepository } from './delegation-check.service';
import { DelegationHealthController } from './delegation-health.controller';
import { HubCheckService } from './hub-check.service';
import { HubReachabilityRepository } from './hub-reachability.repository';
import { HubReachabilityService } from './hub-reachability.service';
import {
  DEFAULT_DB_TIMEOUT_MS,
  HEALTH_DB_TIMEOUT_MS,
  HEALTH_LOGGER,
  HealthController,
  RELEASE_VERSION,
} from './health.controller';

// SPEC-1/T-07, DSN-1/RZ-08: đặt và gỡ dấu hub không truy cập được. Tách khỏi HealthModule vì cần cấu hình (qua AlertIncidentModule) mà HealthModule đứng riêng
// thì không. HubCheckService (SPEC-4/R-12) là hàm kiểm một hub dùng chung cho job và lượt tay. Route health chạy tay và job delegation-health nhập module này và gọi HubReachabilityService.applyDelegationResults.
@Module({
  imports: [ClockModule, AlertIncidentModule],
  providers: [HubReachabilityRepository, HubReachabilityService, HubCheckService],
  exports: [HubReachabilityService, HubCheckService],
})
export class HubReachabilityModule {}

// SPEC-2/R-16, DSN-1/API-58: health check delegation. Cấu hình và Google đều tùy chọn (@Optional): chưa nối thì route trả 501 và không có gì bị gọi.
// PLAN-3/TK-53: module Google toàn cục của AppModule cấp GoogleAuthService, DirectoryClient, GmailMailClient; AlertSender lấy từ AlertIncidentModule;
// HubReachabilityModule cấp HubReachabilityService để route chạy tay ghi dấu hub.
@Module({
  imports: [ClockModule, AuditModule, AlertIncidentModule, HubReachabilityModule],
  controllers: [DelegationHealthController],
  providers: [DelegationIncidentRepository, DelegationCheckService],
  exports: [DelegationCheckService, HubReachabilityModule],
})
export class DelegationHealthModule {}

// Pool lấy từ DbModule (toàn cục, DSN-1/CMP-15). Version là biến môi trường RELEASE_VERSION nạp lúc build (DSN-1/DM-36).
@Module({
  imports: [DelegationHealthModule],
  controllers: [HealthController],
  providers: [
    { provide: RELEASE_VERSION, useFactory: () => process.env.RELEASE_VERSION },
    { provide: HEALTH_DB_TIMEOUT_MS, useValue: DEFAULT_DB_TIMEOUT_MS },
    { provide: HEALTH_LOGGER, useFactory: () => createLogger().child({ component: 'health' }) },
  ],
})
export class HealthModule {}
