import { Module } from '@nestjs/common';
import { AlertIncidentModule } from '../alerts/alerts.module';
import { ALERT_FROM_ADDRESS, ALERT_LOGGER, AlertSender, SesAlertTransport, createSesClient } from '../alerts/alert-sender';
import { AuditModule } from '../audit/audit.module';
import { ClockModule } from '../common/clock.module';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { createLogger } from '../common/logging/logger';
import { DelegationCheckService, DelegationIncidentRepository } from './delegation-check.service';
import { DelegationHealthController } from './delegation-health.controller';
import { HubReachabilityRepository } from './hub-reachability.repository';
import { HubReachabilityService } from './hub-reachability.service';
import {
  DEFAULT_DB_TIMEOUT_MS,
  HEALTH_DB_TIMEOUT_MS,
  HEALTH_LOGGER,
  HealthController,
  RELEASE_VERSION,
} from './health.controller';

// SPEC-2/R-16, DSN-1/API-58: health check delegation. Cấu hình và Google đều tùy chọn (@Optional): chưa nối thì route trả 501 và không có gì bị gọi.
// Việc nối còn lại (PLAN-3/TK-51): GoogleModule.register phải để global: true (hoặc module này nhập nó) thì GoogleAuthService, DirectoryClient, GmailMailClient
// mới tới được đây. AlertSender dựng lại ở đây theo cùng điều kiện của AlertIncidentModule vì module đó chưa export nó; khi alerts.module.ts export
// AlertSender thì bỏ bản dựng này.
@Module({
  imports: [ClockModule, AuditModule],
  controllers: [DelegationHealthController],
  providers: [
    DelegationIncidentRepository,
    DelegationCheckService,
    { provide: ALERT_LOGGER, useFactory: () => createLogger().child({ component: 'alerts' }) },
    {
      provide: AlertSender,
      inject: [{ token: CONFIG, optional: true }, ALERT_LOGGER],
      useFactory: (config: AppConfig | undefined, logger: ReturnType<typeof createLogger>) =>
        config?.alerts.from_address && config.alerts.ses_region
          ? new AlertSender(config, config.alerts.from_address, new SesAlertTransport(createSesClient(config.alerts.ses_region)), logger)
          : undefined,
    },
  ],
  exports: [DelegationCheckService],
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

// SPEC-1/T-07, DSN-1/RZ-08: đặt và gỡ dấu hub không truy cập được. Tách khỏi HealthModule vì cần cấu hình (qua AlertIncidentModule) mà HealthModule đứng riêng
// thì không. Job kiểm hub của SPEC-4 nhập module này và gọi HubReachabilityService.applyCheck.
@Module({
  imports: [ClockModule, AlertIncidentModule],
  providers: [HubReachabilityRepository, HubReachabilityService],
  exports: [HubReachabilityService],
})
export class HubReachabilityModule {}
