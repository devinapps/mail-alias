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
Object.defineProperty(exports, "__esModule", { value: true });
exports.DelegationHealthController = void 0;
const common_1 = require("@nestjs/common");
const audit_action_decorator_1 = require("../audit/audit-action.decorator");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const delegation_check_service_1 = require("./delegation-check.service");
const hub_reachability_service_1 = require("./hub-reachability.service");
const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';
// DSN-1/API-58, SPEC-2/P-06, SPEC-2/R-16: chạy health check delegation theo yêu cầu. SPEC-1/R-16: @Roles('admin'), alias nhận 403.
// Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh bị từ chối.
let DelegationHealthController = class DelegationHealthController {
    service;
    reachability;
    constructor(service, reachability) {
        this.service = service;
        this.reachability = reachability;
    }
    async run() {
        // Google chưa nối vào ứng dụng (PLAN-3/TK-51): không có gì để kiểm.
        if (!this.service.available)
            throw new error_codes_1.AppError(NOT_IMPLEMENTED_CODE, 501);
        const { results } = await this.service.run();
        // SPEC-2/R-16, DSN-1/RZ-37: cùng hàm với job 02:00, nguồn 'manual'; ghi hay gỡ dấu hub không truy cập được (SPEC-2/AC-136, AC-146).
        await this.reachability.applyDelegationResults('manual', results);
        // Đúng bốn trường của API-58; hubId và kind chỉ dành cho người gọi trong tiến trình.
        return { results: results.map(({ subject, scope, ok, explanation }) => ({ subject, scope, ok, explanation })) };
    }
};
exports.DelegationHealthController = DelegationHealthController;
__decorate([
    (0, common_1.Post)('delegation'),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('delegation_health_check'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], DelegationHealthController.prototype, "run", null);
exports.DelegationHealthController = DelegationHealthController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/health'),
    __metadata("design:paramtypes", [delegation_check_service_1.DelegationCheckService,
        hub_reachability_service_1.HubReachabilityService])
], DelegationHealthController);
