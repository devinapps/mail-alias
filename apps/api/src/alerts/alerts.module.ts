import { type DynamicModule, Module } from '@nestjs/common';
import { AlertIncidentRepository } from './alert-incident.repository';
import { AlertIncidentService } from './alert-incident.service';
import { z } from 'zod';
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

// SPEC-1/R-08: sự cố cảnh báo theo hub và theo alias. AlertSender chưa được cấp ở đây (cần khóa cấu hình From và region); thiếu thì chỉ ghi sự cố.
@Module({ providers: [AlertIncidentRepository, AlertIncidentService], exports: [AlertIncidentService] })
export class AlertIncidentModule {}
