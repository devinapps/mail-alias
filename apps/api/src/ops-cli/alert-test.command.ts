import type { SESv2Client } from '@aws-sdk/client-sesv2';
import type { Logger } from 'pino';
import { z } from 'zod';
import { AlertSender, SesAlertTransport, createSesClient, type AlertContent } from '../alerts/alert-sender';
import type { AppConfig } from '../common/config/config.schema';
// Chỉ import kiểu từ main (main import tệp này) để tránh vòng phụ thuộc lúc chạy.
import type { CliIo, OpsCommand } from './main';

// Exit code theo OpsCommand.run: 0 thành công, 1 lỗi khi chạy, 2 dùng sai.
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;

// Region và địa chỉ gửi đã xác minh trong SES: bắt buộc, không mặc định (xem AlertsModuleOptions).
export interface AlertSenderSettings {
  region: string;
  fromAddress: string;
}

// Mã lý do cố định cho từng nhánh không dựng được bộ gửi; vào log và chọn câu trên màn hình, không bao giờ mang giá trị cấu hình.
export type AlertTestSetupReason =
  | 'config_file_missing'
  | 'config_invalid'
  | 'sender_settings_missing'
  | 'sender_invalid';

const SETUP_SCREEN_MESSAGES: Record<AlertTestSetupReason | 'setup_failed', string> = {
  config_file_missing: 'alert-test: thiếu biến môi trường CONFIG_FILE (đường dẫn tới tệp cấu hình của môi trường)',
  config_invalid: 'alert-test: tệp cấu hình của môi trường không đọc được hoặc không hợp lệ, xem log để biết tên khóa',
  sender_settings_missing:
    'alert-test: chưa có nguồn cấu hình region và địa chỉ gửi của SES (khóa cấu hình chưa được chốt), chưa gửi được',
  sender_invalid: 'alert-test: region hoặc địa chỉ gửi của SES không hợp lệ',
  setup_failed: 'alert-test: không dựng được bộ gửi cảnh báo, xem log để biết lý do',
};

// Chỉ mang mã lý do và tên khóa cấu hình (không mang giá trị); message cố định, không chép giá trị đầu vào.
export class AlertTestSetupError extends Error {
  constructor(
    readonly reason: AlertTestSetupReason,
    readonly configKeys: string[] = [],
  ) {
    super(`alert-test: ${reason}`);
    this.name = 'AlertTestSetupError';
  }
}

// Cùng kiểm tra với AlertsModule.register: sai hoặc thiếu thì lỗi, không dựng bộ gửi.
export function buildSesAlertSender(
  config: AppConfig,
  settings: AlertSenderSettings,
  logger: Logger,
  createClient: (region: string) => Pick<SESv2Client, 'send'> = createSesClient,
): AlertSender {
  if (!z.email().safeParse(settings.fromAddress).success) throw new AlertTestSetupError('sender_invalid');
  if (typeof settings.region !== 'string' || settings.region.trim() === '') throw new AlertTestSetupError('sender_invalid');
  return new AlertSender(config, settings.fromAddress, new SesAlertTransport(createClient(settings.region)), logger);
}

export interface AlertTestDeps {
  createSender(): Pick<AlertSender, 'send'>;
  // Logger của CLI (stderr); AlertSender dùng logger riêng được truyền lúc dựng.
  logger: Logger;
}

const TEST_ALERT: AlertContent = {
  subject: 'Cảnh báo thử từ ops-cli',
  text: 'Đây là cảnh báo thử do lệnh alert-test gửi để kiểm tra kênh cảnh báo; không cần xử lý.',
};

// DSN-1/API-94 (SPEC-4/R-12): Operator gửi cảnh báo thử tới hộp thư vận hành.
// Gửi lỗi thì exit 1 và AlertSender đã ghi log; thông báo ra màn hình là câu cố định, không mang chi tiết SES hay địa chỉ.
export function createAlertTestCommand({ createSender, logger }: AlertTestDeps): OpsCommand {
  return {
    name: 'alert-test',
    usage: 'alert-test',
    async run(args: string[], io: CliIo): Promise<number> {
      if (args.length > 0) {
        io.err('Usage: ops-cli alert-test');
        return EXIT_USAGE;
      }
      let sender: Pick<AlertSender, 'send'>;
      try {
        sender = createSender();
      } catch (error) {
        const setup = error instanceof AlertTestSetupError ? error : undefined;
        const reason = setup?.reason ?? 'setup_failed';
        logger.error(
          { reason, ...(setup && setup.configKeys.length > 0 ? { configKeys: setup.configKeys } : {}) },
          'Không dựng được bộ gửi cảnh báo thử',
        );
        io.err(SETUP_SCREEN_MESSAGES[reason]);
        return EXIT_FAILURE;
      }
      if (!(await sender.send(TEST_ALERT))) {
        io.err('alert-test: gửi cảnh báo thử thất bại qua kênh SES, xem log để biết thêm');
        return EXIT_FAILURE;
      }
      io.out('alert-test: đã gửi cảnh báo thử tới hộp thư vận hành');
      return EXIT_OK;
    },
  };
}
