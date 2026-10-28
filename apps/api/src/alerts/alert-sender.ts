import { SendEmailCommand, type SESv2Client } from '@aws-sdk/client-sesv2';
import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';
import type { AppConfig } from '../common/config/config.schema';
import { CONFIG } from '../common/config/config.module';

export const ALERT_FROM_ADDRESS = Symbol('ALERT_FROM_ADDRESS');
export const ALERT_TRANSPORT = Symbol('ALERT_TRANSPORT');
export const ALERT_LOGGER = Symbol('ALERT_LOGGER');

export interface AlertContent {
  subject: string;
  text: string;
}

export interface AlertMessage extends AlertContent {
  from: string;
  to: string;
}

// Cổng gửi thư: AlertSender chỉ biết giao diện này, bộ chuyển SES nằm gọn ở SesAlertTransport.
export interface AlertTransport {
  send(message: AlertMessage): Promise<void>;
}

// DSN-1/DEC-13: Amazon SES; client được dựng không kèm khóa truy cập nên SDK lấy thông tin xác thực từ role IAM của EC2.
@Injectable()
export class SesAlertTransport implements AlertTransport {
  constructor(private readonly client: Pick<SESv2Client, 'send'>) {}

  async send(message: AlertMessage): Promise<void> {
    await this.client.send(
      new SendEmailCommand({
        FromEmailAddress: message.from,
        Destination: { ToAddresses: [message.to] },
        Content: {
          Simple: {
            Subject: { Data: message.subject, Charset: 'UTF-8' },
            Body: { Text: { Data: message.text, Charset: 'UTF-8' } },
          },
        },
      }),
    );
  }
}

// DSN-1/CMP-10: gửi cảnh báo tới hộp thư vận hành. SPEC-4/T-07: địa chỉ nhận là ops.mailbox của cấu hình,
// không phụ thuộc hộp thư hub hay tài khoản cá nhân.
@Injectable()
export class AlertSender {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(ALERT_FROM_ADDRESS) private readonly fromAddress: string,
    @Inject(ALERT_TRANSPORT) private readonly transport: AlertTransport,
    @Inject(ALERT_LOGGER) private readonly logger: Logger,
  ) {}

  // SPEC-4/R-11, DSN-1/RZ-87: lỗi gửi cảnh báo không bao giờ làm hỏng request của người dùng, chỉ được ghi log;
  // vì vậy không bao giờ reject. Trả true khi SES nhận thư, false khi lỗi (để lệnh alert-test đặt exit code).
  // Log chỉ mang bản rút gọn của lỗi (type, code, status), không địa chỉ, tiêu đề hay nội dung thư.
  async send(content: AlertContent): Promise<boolean> {
    try {
      await this.transport.send({ from: this.fromAddress, to: this.config.ops.mailbox, ...content });
      return true;
    } catch (error) {
      this.logger.error({ err: error }, 'Không gửi được cảnh báo qua kênh SES');
      return false;
    }
  }
}
