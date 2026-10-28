import { Module } from '@nestjs/common';
import { createLogger } from '../common/logging/logger';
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
