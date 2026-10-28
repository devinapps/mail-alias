import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Logger } from 'pino';
import type { AppConfig } from '../common/config/config.schema';
import { CONFIG } from '../common/config/config.module';

export const ALERT_FROM_ADDRESS = Symbol('ALERT_FROM_ADDRESS');
export const ALERT_TRANSPORT = Symbol('ALERT_TRANSPORT');
export const ALERT_LOGGER = Symbol('ALERT_LOGGER');
export const ALERT_TIMEOUT_MS = Symbol('ALERT_TIMEOUT_MS');

// Giới hạn cứng cho một lần gửi: AlertSender.send không bao giờ treo (SPEC-4/R-11).
export const DEFAULT_ALERT_TIMEOUT_MS = 10_000;
// Timeout của client SES, ngắn hơn giới hạn trên để SDK tự huỷ socket trước khi AlertSender bỏ cuộc.
const SES_CONNECTION_TIMEOUT_MS = 3_000;
const SES_REQUEST_TIMEOUT_MS = 8_000;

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

// Region bắt buộc truyền vào: SDK ném 'Region is missing' khi dựng client mà không có region. Không kèm khóa truy cập
// nên SDK lấy thông tin xác thực từ role IAM của EC2 (DSN-1/DEC-13).
export function createSesClient(region: string): SESv2Client {
  return new SESv2Client({
    region,
    requestHandler: { connectionTimeout: SES_CONNECTION_TIMEOUT_MS, requestTimeout: SES_REQUEST_TIMEOUT_MS },
  });
}

// Tiêu đề thư là một dòng header: gộp CR, LF và ký tự điều khiển khác (kèm khoảng trắng bao quanh) thành một khoảng trắng.
const HEADER_BREAK_PATTERN = /\s*[\p{Cc}\u2028\u2029]+\s*/gu;

// Tên lỗi chỉ được vào log khi là định danh chặt chẽ (ThrottlingException, MessageRejected, Error, ...).
const SAFE_REASON_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

class AlertSendTimeout extends Error {
  override readonly name = 'AlertSendTimeout';
}

// DSN-1/DEC-13: Amazon SES.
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
            Subject: { Data: message.subject.replace(HEADER_BREAK_PATTERN, ' '), Charset: 'UTF-8' },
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
    @Optional() @Inject(ALERT_TIMEOUT_MS) private readonly timeoutMs: number = DEFAULT_ALERT_TIMEOUT_MS,
  ) {}

  // SPEC-4/R-11, DSN-1/RZ-87: lỗi gửi cảnh báo không bao giờ làm hỏng request của người dùng, chỉ được ghi log;
  // vì vậy không bao giờ reject và không bao giờ treo quá timeoutMs. Trả true khi SES nhận thư, false khi lỗi hay quá hạn
  // (để lệnh alert-test đặt exit code). Log chỉ mang bản rút gọn của lỗi (type, code, status) và reason (tên lỗi nếu là
  // định danh an toàn), không địa chỉ, tiêu đề hay nội dung thư.
  async send(content: AlertContent): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const sending = Promise.resolve().then(() =>
        this.transport.send({ from: this.fromAddress, to: this.config.ops.mailbox, ...content }),
      );
      // Promise.race đã đăng ký xử lý cho sending nên lần từ chối muộn sau hạn không thành unhandled rejection.
      const expired = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new AlertSendTimeout()), this.timeoutMs);
      });
      await Promise.race([sending, expired]);
      return true;
    } catch (error) {
      const name = error instanceof Error ? error.name : undefined;
      const reason = typeof name === 'string' && SAFE_REASON_PATTERN.test(name) ? name : undefined;
      this.logger.error({ err: error, ...(reason ? { reason } : {}) }, 'Không gửi được cảnh báo qua kênh SES');
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
