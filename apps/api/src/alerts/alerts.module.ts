import { SESv2Client } from '@aws-sdk/client-sesv2';
import { type DynamicModule, Module } from '@nestjs/common';
import { z } from 'zod';
import { createLogger } from '../common/logging/logger';
import { ALERT_FROM_ADDRESS, ALERT_LOGGER, ALERT_TRANSPORT, AlertSender, SesAlertTransport } from './alert-sender';

export interface AlertsModuleOptions {
  // Địa chỉ gửi đã xác minh trong SES. Owner chưa chốt nên không có mặc định: bên dựng app phải truyền vào.
  fromAddress: string;
}

@Module({})
export class AlertsModule {
  // Địa chỉ gửi sai hoặc thiếu thì lỗi ngay lúc dựng module, theo SPEC-4/R-04 (thiếu cài đặt bắt buộc thì không khởi động).
  static register(options: AlertsModuleOptions): DynamicModule {
    if (!z.email().safeParse(options.fromAddress).success) {
      throw new Error('AlertsModule: fromAddress phải là một địa chỉ email hợp lệ');
    }
    return {
      module: AlertsModule,
      providers: [
        { provide: ALERT_FROM_ADDRESS, useValue: options.fromAddress },
        // Không truyền khóa truy cập: SDK dùng chuỗi nhà cung cấp mặc định, tới role IAM của EC2 (DSN-1/DEC-13).
        { provide: ALERT_TRANSPORT, useFactory: () => new SesAlertTransport(new SESv2Client({})) },
        { provide: ALERT_LOGGER, useFactory: () => createLogger().child({ component: 'alerts' }) },
        AlertSender,
      ],
      exports: [AlertSender],
    };
  }
}
