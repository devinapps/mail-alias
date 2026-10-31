"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var AlertsModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AlertIncidentModule = exports.AlertsModule = void 0;
const common_1 = require("@nestjs/common");
const alert_incident_repository_1 = require("./alert-incident.repository");
const alert_incident_service_1 = require("./alert-incident.service");
const zod_1 = require("zod");
const config_module_1 = require("../common/config/config.module");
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
// SPEC-1/R-08: sự cố cảnh báo theo hub và theo alias. AlertSender chưa được cấp ở đây (cần khóa cấu hình From và region); thiếu thì chỉ ghi sự cố.
let AlertIncidentModule = class AlertIncidentModule {
};
exports.AlertIncidentModule = AlertIncidentModule;
exports.AlertIncidentModule = AlertIncidentModule = __decorate([
    (0, common_1.Module)({
        providers: [
            alert_incident_repository_1.AlertIncidentRepository,
            alert_incident_service_1.AlertIncidentService,
            // Bộ gửi chỉ được dựng khi cấu hình có đủ alerts.from_address và alerts.ses_region; thiếu thì không có AlertSender (undefined).
            { provide: alert_sender_1.ALERT_FROM_ADDRESS, inject: [config_module_1.CONFIG], useFactory: (config) => config.alerts.from_address },
            { provide: alert_sender_1.ALERT_LOGGER, useFactory: () => (0, logger_1.createLogger)().child({ component: 'alerts' }) },
            {
                provide: alert_sender_1.AlertSender,
                inject: [config_module_1.CONFIG, alert_sender_1.ALERT_LOGGER],
                useFactory: (config, logger) => config.alerts.from_address && config.alerts.ses_region
                    ? new alert_sender_1.AlertSender(config, config.alerts.from_address, new alert_sender_1.SesAlertTransport((0, alert_sender_1.createSesClient)(config.alerts.ses_region)), logger)
                    : undefined,
            },
        ],
        exports: [alert_incident_service_1.AlertIncidentService],
    })
], AlertIncidentModule);
