import { type DynamicModule, Global, Module } from '@nestjs/common';
import { AlertIncidentRepository } from './alert-incident.repository';
import { AlertIncidentService } from './alert-incident.service';
import { IncidentReminderJob } from './incident-reminder.job';
import { z } from 'zod';
import { loadConfig } from '../common/config/config.loader';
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

// PLAN-3/TK-53: bộ gửi cảnh báo của ứng dụng, toàn cục để đối soát, quét chỗ giữ, health check và AlertIncidentService nhận nó qua @Optional. Dựng lúc quét module
// từ tệp cấu hình (CONFIG_FILE): chỉ khi có đủ alerts.from_address và alerts.ses_region mới có provider AlertSender (useValue); thiếu thì module rỗng, không có
// provider nào tranh chỗ với bản của module khác (test cấp AlertSender giả không phụ thuộc thứ tự resolve của Nest). Cấu hình lỗi thì cũng rỗng:
// ConfigModule mới là nơi thoát có tên khóa.
@Global()
@Module({})
export class AlertSenderModule {
  static async fromConfigFile(env: Record<string, string | undefined> = process.env): Promise<DynamicModule> {
    let config: AppConfig | undefined;
    try {
      config = env.CONFIG_FILE ? loadConfig(env.CONFIG_FILE) : undefined;
    } catch {
      config = undefined;
    }
    if (!config?.alerts.from_address || !config.alerts.ses_region) return { module: AlertSenderModule };
    const sender = new AlertSender(config, config.alerts.from_address, new SesAlertTransport(createSesClient(config.alerts.ses_region)), createLogger().child({ component: 'alerts' }));
    return { module: AlertSenderModule, providers: [{ provide: AlertSender, useValue: sender }], exports: [AlertSender] };
  }
}

// SPEC-1/R-08: sự cố cảnh báo theo hub và theo alias. AlertSender (nếu có) do AlertSenderModule cấp; thiếu thì chỉ ghi sự cố.
@Module({
  providers: [AlertIncidentRepository, AlertIncidentService, IncidentReminderJob],
  exports: [AlertIncidentService, IncidentReminderJob],
})
export class AlertIncidentModule {}
