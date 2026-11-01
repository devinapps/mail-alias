import { type DynamicModule, Global, Module } from '@nestjs/common';
import { AlertIncidentRepository } from './alert-incident.repository';
import { AlertIncidentService } from './alert-incident.service';
import type { Logger } from 'pino';
import { z } from 'zod';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { createLogger } from '../common/logging/logger';
import {
  ALERT_FROM_ADDRESS,
  ALERT_LOGGER,
  ALERT_TRANSPORT,
  AlertSender,
  SesAlertTransport,
  createSesClient,
} from './alert-sender';

// fromAddress và region cần một khóa cấu hình do owner quyết định (xem ghi chú PLAN-1); chưa có nên cả hai bắt buộc, không mặc định.
export interface AlertsModuleOptions {
  // Địa chỉ gửi đã xác minh trong SES.
  fromAddress: string;
  // Region của SES.
  region: string;
}

@Module({})
export class AlertsModule {
  // Địa chỉ gửi sai hoặc thiếu thì lỗi ngay lúc dựng module, theo SPEC-4/R-04 (thiếu cài đặt bắt buộc thì không khởi động).
  static register(options: AlertsModuleOptions): DynamicModule {
    if (!z.email().safeParse(options.fromAddress).success) {
      throw new Error('AlertsModule: fromAddress phải là một địa chỉ email hợp lệ');
    }
    if (typeof options.region !== 'string' || options.region.trim() === '') {
      throw new Error('AlertsModule: region là bắt buộc và không được để trống');
    }
    const region = options.region;
    return {
      module: AlertsModule,
      providers: [
        { provide: ALERT_FROM_ADDRESS, useValue: options.fromAddress },
        // Không truyền khóa truy cập: SDK dùng chuỗi nhà cung cấp mặc định, tới role IAM của EC2 (DSN-1/DEC-13).
        { provide: ALERT_TRANSPORT, useFactory: () => new SesAlertTransport(createSesClient(region)) },
        { provide: ALERT_LOGGER, useFactory: () => createLogger().child({ component: 'alerts' }) },
        AlertSender,
      ],
      exports: [AlertSender],
    };
  }
}

// SPEC-1/R-08: sự cố cảnh báo theo hub và theo alias. AlertSender chỉ dựng khi cấu hình có alerts.from_address và alerts.ses_region; thiếu thì chỉ ghi sự cố.
// PLAN-3/TK-53: toàn cục và export AlertSender để đối soát, quét chỗ giữ, health check nhận nó qua @Optional mà không phải import từng module.
@Global()
@Module({
  providers: [
    AlertIncidentRepository,
    AlertIncidentService,
    // Bộ gửi chỉ được dựng khi cấu hình có đủ alerts.from_address và alerts.ses_region; thiếu thì không có AlertSender (undefined).
    { provide: ALERT_FROM_ADDRESS, inject: [CONFIG], useFactory: (config: AppConfig) => config.alerts.from_address },
    { provide: ALERT_LOGGER, useFactory: () => createLogger().child({ component: 'alerts' }) },
    {
      provide: AlertSender,
      inject: [CONFIG, ALERT_LOGGER],
      useFactory: (config: AppConfig, logger: Logger) =>
        config.alerts.from_address && config.alerts.ses_region
          ? new AlertSender(config, config.alerts.from_address, new SesAlertTransport(createSesClient(config.alerts.ses_region)), logger)
          : undefined,
    },
  ],
  exports: [AlertIncidentService, AlertSender],
})
export class AlertIncidentModule {}
