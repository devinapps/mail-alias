"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var AlertsModule_1, AlertSenderModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AlertIncidentModule = exports.AlertSenderModule = exports.AlertsModule = void 0;
const common_1 = require("@nestjs/common");
const alert_incident_repository_1 = require("./alert-incident.repository");
const alert_incident_service_1 = require("./alert-incident.service");
const zod_1 = require("zod");
const config_loader_1 = require("../common/config/config.loader");
const logger_1 = require("../common/logging/logger");
const alert_sender_1 = require("./alert-sender");
let AlertsModule = AlertsModule_1 = class AlertsModule {
    // Địa chỉ gửi sai hoặc thiếu thì lỗi ngay lúc dựng module, theo SPEC-4/R-04 (thiếu cài đặt bắt buộc thì không khởi động).
    static register(options) {
        if (!zod_1.z.email().safeParse(options.fromAddress).success) {
            throw new Error('AlertsModule: fromAddress phải là một địa chỉ email hợp lệ');
        }
        if (typeof options.region !== 'string' || options.region.trim() === '') {
            throw new Error('AlertsModule: region là bắt buộc và không được để trống');
        }
        const region = options.region;
        return {
            module: AlertsModule_1,
            providers: [
                { provide: alert_sender_1.ALERT_FROM_ADDRESS, useValue: options.fromAddress },
                // Không truyền khóa truy cập: SDK dùng chuỗi nhà cung cấp mặc định, tới role IAM của EC2 (DSN-1/DEC-13).
                { provide: alert_sender_1.ALERT_TRANSPORT, useFactory: () => new alert_sender_1.SesAlertTransport((0, alert_sender_1.createSesClient)(region)) },
                { provide: alert_sender_1.ALERT_LOGGER, useFactory: () => (0, logger_1.createLogger)().child({ component: 'alerts' }) },
                alert_sender_1.AlertSender,
            ],
            exports: [alert_sender_1.AlertSender],
        };
    }
};
exports.AlertsModule = AlertsModule;
exports.AlertsModule = AlertsModule = AlertsModule_1 = __decorate([
    (0, common_1.Module)({})
], AlertsModule);
// PLAN-3/TK-53: bộ gửi cảnh báo của ứng dụng, toàn cục để đối soát, quét chỗ giữ, health check và AlertIncidentService nhận nó qua @Optional. Dựng lúc quét module
// từ tệp cấu hình (CONFIG_FILE): chỉ khi có đủ alerts.from_address và alerts.ses_region mới có provider AlertSender (useValue); thiếu thì module rỗng, không có
// provider nào tranh chỗ với bản của module khác (test cấp AlertSender giả không phụ thuộc thứ tự resolve của Nest). Cấu hình lỗi thì cũng rỗng:
// ConfigModule mới là nơi thoát có tên khóa.
let AlertSenderModule = AlertSenderModule_1 = class AlertSenderModule {
    static async fromConfigFile(env = process.env) {
        let config;
        try {
            config = env.CONFIG_FILE ? (0, config_loader_1.loadConfig)(env.CONFIG_FILE) : undefined;
        }
        catch {
            config = undefined;
        }
        if (!config?.alerts.from_address || !config.alerts.ses_region)
            return { module: AlertSenderModule_1 };
        const sender = new alert_sender_1.AlertSender(config, config.alerts.from_address, new alert_sender_1.SesAlertTransport((0, alert_sender_1.createSesClient)(config.alerts.ses_region)), (0, logger_1.createLogger)().child({ component: 'alerts' }));
        return { module: AlertSenderModule_1, providers: [{ provide: alert_sender_1.AlertSender, useValue: sender }], exports: [alert_sender_1.AlertSender] };
    }
};
exports.AlertSenderModule = AlertSenderModule;
exports.AlertSenderModule = AlertSenderModule = AlertSenderModule_1 = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({})
], AlertSenderModule);
// SPEC-1/R-08: sự cố cảnh báo theo hub và theo alias. AlertSender (nếu có) do AlertSenderModule cấp; thiếu thì chỉ ghi sự cố.
let AlertIncidentModule = class AlertIncidentModule {
};
exports.AlertIncidentModule = AlertIncidentModule;
exports.AlertIncidentModule = AlertIncidentModule = __decorate([
    (0, common_1.Module)({
        providers: [alert_incident_repository_1.AlertIncidentRepository, alert_incident_service_1.AlertIncidentService],
        exports: [alert_incident_service_1.AlertIncidentService],
    })
], AlertIncidentModule);
