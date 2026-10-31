"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AlertTestSetupError = void 0;
exports.buildSesAlertSender = buildSesAlertSender;
exports.createAlertTestCommand = createAlertTestCommand;
const zod_1 = require("zod");
const alert_sender_1 = require("../alerts/alert-sender");
// Exit code theo OpsCommand.run: 0 thành công, 1 lỗi khi chạy, 2 dùng sai.
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
const SETUP_SCREEN_MESSAGES = {
    config_file_missing: 'alert-test: thiếu biến môi trường CONFIG_FILE (đường dẫn tới tệp cấu hình của môi trường)',
    config_invalid: 'alert-test: tệp cấu hình của môi trường không đọc được hoặc không hợp lệ, xem log để biết tên khóa',
    sender_settings_missing: 'alert-test: chưa có nguồn cấu hình region và địa chỉ gửi của SES (khóa cấu hình chưa được chốt), chưa gửi được',
    sender_invalid: 'alert-test: region hoặc địa chỉ gửi của SES không hợp lệ',
    setup_failed: 'alert-test: không dựng được bộ gửi cảnh báo, xem log để biết lý do',
};
// Chỉ mang mã lý do và tên khóa cấu hình (không mang giá trị); message cố định, không chép giá trị đầu vào.
class AlertTestSetupError extends Error {
    reason;
    configKeys;
    constructor(reason, configKeys = []) {
        super(`alert-test: ${reason}`);
        this.reason = reason;
        this.configKeys = configKeys;
        this.name = 'AlertTestSetupError';
    }
}
exports.AlertTestSetupError = AlertTestSetupError;
// Cùng kiểm tra với AlertsModule.register: sai hoặc thiếu thì lỗi, không dựng bộ gửi.
function buildSesAlertSender(config, settings, logger, createClient = alert_sender_1.createSesClient) {
    if (!zod_1.z.email().safeParse(settings.fromAddress).success)
        throw new AlertTestSetupError('sender_invalid');
    if (typeof settings.region !== 'string' || settings.region.trim() === '')
        throw new AlertTestSetupError('sender_invalid');
    return new alert_sender_1.AlertSender(config, settings.fromAddress, new alert_sender_1.SesAlertTransport(createClient(settings.region)), logger);
}
const TEST_ALERT = {
    subject: 'Cảnh báo thử từ ops-cli',
    text: 'Đây là cảnh báo thử do lệnh alert-test gửi để kiểm tra kênh cảnh báo; không cần xử lý.',
};
// DSN-1/API-94 (SPEC-4/R-12): Operator gửi cảnh báo thử tới hộp thư vận hành.
// Gửi lỗi thì exit 1 và AlertSender đã ghi log; thông báo ra màn hình là câu cố định, không mang chi tiết SES hay địa chỉ.
function createAlertTestCommand({ createSender, logger }) {
    return {
        name: 'alert-test',
        usage: 'alert-test',
        async run(args, io) {
            if (args.length > 0) {
                io.err('Usage: ops-cli alert-test');
                return EXIT_USAGE;
            }
            let sender;
            try {
                sender = createSender();
            }
            catch (error) {
                const setup = error instanceof AlertTestSetupError ? error : undefined;
                const reason = setup?.reason ?? 'setup_failed';
                logger.error({ reason, ...(setup && setup.configKeys.length > 0 ? { configKeys: setup.configKeys } : {}) }, 'Không dựng được bộ gửi cảnh báo thử');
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
