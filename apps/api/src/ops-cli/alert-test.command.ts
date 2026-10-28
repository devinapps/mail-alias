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

// Cùng kiểm tra với AlertsModule.register: sai hoặc thiếu thì lỗi, không dựng bộ gửi.
export function buildSesAlertSender(config: AppConfig, settings: AlertSenderSettings, logger: Logger): AlertSender {
  if (!z.email().safeParse(settings.fromAddress).success) {
    throw new Error('fromAddress phải là một địa chỉ email hợp lệ');
  }
  if (typeof settings.region !== 'string' || settings.region.trim() === '') {
    throw new Error('region là bắt buộc và không được để trống');
  }
  return new AlertSender(config, settings.fromAddress, new SesAlertTransport(createSesClient(settings.region)), logger);
}

export interface AlertTestDeps {
  createSender(): Pick<AlertSender, 'send'>;
}

const TEST_ALERT: AlertContent = {
  subject: 'Cảnh báo thử từ ops-cli',
  text: 'Đây là cảnh báo thử do lệnh alert-test gửi để kiểm tra kênh cảnh báo; không cần xử lý.',
};

// DSN-1/API-94 (SPEC-4/R-12): Operator gửi cảnh báo thử tới hộp thư vận hành.
// Gửi lỗi thì exit 1 và AlertSender đã ghi log; thông báo ra màn hình là câu cố định, không mang chi tiết SES hay địa chỉ.
export function createAlertTestCommand({ createSender }: AlertTestDeps): OpsCommand {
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
      } catch {
        io.err('alert-test: không dựng được bộ gửi cảnh báo, kiểm tra cấu hình của môi trường');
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
