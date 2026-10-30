import { Module } from '@nestjs/common';
import { AlertIncidentModule } from '../alerts/alerts.module';
import { ClockModule } from '../common/clock.module';
import { createLogger } from '../common/logging/logger';
import { HubReachabilityRepository } from './hub-reachability.repository';
import { HubReachabilityService } from './hub-reachability.service';
import {
  DEFAULT_DB_TIMEOUT_MS,
  HEALTH_DB_TIMEOUT_MS,
  HEALTH_LOGGER,
  HealthController,
  RELEASE_VERSION,
} from './health.controller';

// Pool lấy từ DbModule (toàn cục, DSN-1/CMP-15). Version là biến môi trường RELEASE_VERSION nạp lúc build (DSN-1/DM-36).
@Module({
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
