"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AlertSender = exports.SesAlertTransport = exports.DEFAULT_ALERT_TIMEOUT_MS = exports.ALERT_TIMEOUT_MS = exports.ALERT_LOGGER = exports.ALERT_TRANSPORT = exports.ALERT_FROM_ADDRESS = void 0;
exports.createSesClient = createSesClient;
const client_sesv2_1 = require("@aws-sdk/client-sesv2");
const common_1 = require("@nestjs/common");
const config_module_1 = require("../common/config/config.module");
exports.ALERT_FROM_ADDRESS = Symbol('ALERT_FROM_ADDRESS');
exports.ALERT_TRANSPORT = Symbol('ALERT_TRANSPORT');
exports.ALERT_LOGGER = Symbol('ALERT_LOGGER');
exports.ALERT_TIMEOUT_MS = Symbol('ALERT_TIMEOUT_MS');
// Giới hạn cứng cho một lần gửi: AlertSender.send không bao giờ treo (SPEC-4/R-11).
exports.DEFAULT_ALERT_TIMEOUT_MS = 10_000;
// Timeout của client SES, ngắn hơn giới hạn trên để SDK tự huỷ socket trước khi AlertSender bỏ cuộc.
const SES_CONNECTION_TIMEOUT_MS = 3_000;
const SES_REQUEST_TIMEOUT_MS = 8_000;
// Region bắt buộc truyền vào: SDK ném 'Region is missing' khi dựng client mà không có region. Không kèm khóa truy cập
// nên SDK lấy thông tin xác thực từ role IAM của EC2 (DSN-1/DEC-13).
function createSesClient(region) {
    return new client_sesv2_1.SESv2Client({
        region,
        requestHandler: { connectionTimeout: SES_CONNECTION_TIMEOUT_MS, requestTimeout: SES_REQUEST_TIMEOUT_MS },
    });
}
// Tiêu đề thư là một dòng header: gộp CR, LF và ký tự điều khiển khác (kèm khoảng trắng bao quanh) thành một khoảng trắng.
const HEADER_BREAK_PATTERN = /\s*[\p{Cc}\u2028\u2029]+\s*/gu;
// Tên lỗi chỉ được vào log khi là định danh chặt chẽ (ThrottlingException, MessageRejected, Error, ...).
const SAFE_REASON_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
class AlertSendTimeout extends Error {
    name = 'AlertSendTimeout';
}
// DSN-1/DEC-13: Amazon SES.
let SesAlertTransport = class SesAlertTransport {
    client;
    constructor(client) {
        this.client = client;
    }
    async send(message) {
        await this.client.send(new client_sesv2_1.SendEmailCommand({
            FromEmailAddress: message.from,
            Destination: { ToAddresses: [message.to] },
            Content: {
                Simple: {
                    Subject: { Data: message.subject.replace(HEADER_BREAK_PATTERN, ' '), Charset: 'UTF-8' },
                    Body: { Text: { Data: message.text, Charset: 'UTF-8' } },
                },
            },
        }));
    }
};
exports.SesAlertTransport = SesAlertTransport;
exports.SesAlertTransport = SesAlertTransport = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [Object])
], SesAlertTransport);
// DSN-1/CMP-10: gửi cảnh báo tới hộp thư vận hành. SPEC-4/T-07: địa chỉ nhận là ops.mailbox của cấu hình,
// không phụ thuộc hộp thư hub hay tài khoản cá nhân.
let AlertSender = class AlertSender {
    config;
    fromAddress;
    transport;
    logger;
    timeoutMs;
    constructor(config, fromAddress, transport, logger, timeoutMs = exports.DEFAULT_ALERT_TIMEOUT_MS) {
        this.config = config;
        this.fromAddress = fromAddress;
        this.transport = transport;
        this.logger = logger;
        this.timeoutMs = timeoutMs;
    }
    // SPEC-4/R-11, DSN-1/RZ-87: lỗi gửi cảnh báo không bao giờ làm hỏng request của người dùng, chỉ được ghi log;
    // vì vậy không bao giờ reject và không bao giờ treo quá timeoutMs. Trả true khi SES nhận thư, false khi lỗi hay quá hạn
    // (để lệnh alert-test đặt exit code). Log chỉ mang bản rút gọn của lỗi (type, code, status) và reason (tên lỗi nếu là
    // định danh an toàn), không địa chỉ, tiêu đề hay nội dung thư.
    async send(content) {
        let timer;
        try {
            const sending = Promise.resolve().then(() => this.transport.send({ from: this.fromAddress, to: this.config.ops.mailbox, ...content }));
            // Promise.race đã đăng ký xử lý cho sending nên lần từ chối muộn sau hạn không thành unhandled rejection.
            const expired = new Promise((_resolve, reject) => {
                timer = setTimeout(() => reject(new AlertSendTimeout()), this.timeoutMs);
            });
            await Promise.race([sending, expired]);
            return true;
        }
        catch (error) {
            const name = error instanceof Error ? error.name : undefined;
            const reason = typeof name === 'string' && SAFE_REASON_PATTERN.test(name) ? name : undefined;
            this.logger.error({ err: error, ...(reason ? { reason } : {}) }, 'Không gửi được cảnh báo qua kênh SES');
            return false;
        }
        finally {
            clearTimeout(timer);
        }
    }
};
exports.AlertSender = AlertSender;
exports.AlertSender = AlertSender = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(config_module_1.CONFIG)),
    __param(1, (0, common_1.Inject)(exports.ALERT_FROM_ADDRESS)),
    __param(2, (0, common_1.Inject)(exports.ALERT_TRANSPORT)),
    __param(3, (0, common_1.Inject)(exports.ALERT_LOGGER)),
    __param(4, (0, common_1.Optional)()),
    __param(4, (0, common_1.Inject)(exports.ALERT_TIMEOUT_MS)),
    __metadata("design:paramtypes", [Object, String, Object, Object, Number])
], AlertSender);
