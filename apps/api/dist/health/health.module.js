"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthModule = exports.DelegationHealthModule = exports.HubReachabilityModule = void 0;
const common_1 = require("@nestjs/common");
const alerts_module_1 = require("../alerts/alerts.module");
const audit_module_1 = require("../audit/audit.module");
const clock_module_1 = require("../common/clock.module");
const logger_1 = require("../common/logging/logger");
const delegation_check_service_1 = require("./delegation-check.service");
const delegation_health_controller_1 = require("./delegation-health.controller");
const hub_reachability_repository_1 = require("./hub-reachability.repository");
const hub_reachability_service_1 = require("./hub-reachability.service");
const health_controller_1 = require("./health.controller");
// SPEC-1/T-07, DSN-1/RZ-08: đặt và gỡ dấu hub không truy cập được. Tách khỏi HealthModule vì cần cấu hình (qua AlertIncidentModule) mà HealthModule đứng riêng
// thì không. Route health chạy tay và job delegation-health nhập module này và gọi HubReachabilityService.applyDelegationResults.
let HubReachabilityModule = class HubReachabilityModule {
};
exports.HubReachabilityModule = HubReachabilityModule;
exports.HubReachabilityModule = HubReachabilityModule = __decorate([
    (0, common_1.Module)({
        imports: [clock_module_1.ClockModule, alerts_module_1.AlertIncidentModule],
        providers: [hub_reachability_repository_1.HubReachabilityRepository, hub_reachability_service_1.HubReachabilityService],
        exports: [hub_reachability_service_1.HubReachabilityService],
    })
], HubReachabilityModule);
// SPEC-2/R-16, DSN-1/API-58: health check delegation. Cấu hình và Google đều tùy chọn (@Optional): chưa nối thì route trả 501 và không có gì bị gọi.
// PLAN-3/TK-53: module Google toàn cục của AppModule cấp GoogleAuthService, DirectoryClient, GmailMailClient; AlertSender lấy từ AlertIncidentModule;
// HubReachabilityModule cấp HubReachabilityService để route chạy tay ghi dấu hub.
let DelegationHealthModule = class DelegationHealthModule {
};
exports.DelegationHealthModule = DelegationHealthModule;
exports.DelegationHealthModule = DelegationHealthModule = __decorate([
    (0, common_1.Module)({
        imports: [clock_module_1.ClockModule, audit_module_1.AuditModule, alerts_module_1.AlertIncidentModule, HubReachabilityModule],
        controllers: [delegation_health_controller_1.DelegationHealthController],
        providers: [delegation_check_service_1.DelegationIncidentRepository, delegation_check_service_1.DelegationCheckService],
        exports: [delegation_check_service_1.DelegationCheckService, HubReachabilityModule],
    })
], DelegationHealthModule);
// Pool lấy từ DbModule (toàn cục, DSN-1/CMP-15). Version là biến môi trường RELEASE_VERSION nạp lúc build (DSN-1/DM-36).
let HealthModule = class HealthModule {
};
exports.HealthModule = HealthModule;
exports.HealthModule = HealthModule = __decorate([
    (0, common_1.Module)({
        imports: [DelegationHealthModule],
        controllers: [health_controller_1.HealthController],
        providers: [
            { provide: health_controller_1.RELEASE_VERSION, useFactory: () => process.env.RELEASE_VERSION },
            { provide: health_controller_1.HEALTH_DB_TIMEOUT_MS, useValue: health_controller_1.DEFAULT_DB_TIMEOUT_MS },
            { provide: health_controller_1.HEALTH_LOGGER, useFactory: () => (0, logger_1.createLogger)().child({ component: 'health' }) },
        ],
    })
], HealthModule);
