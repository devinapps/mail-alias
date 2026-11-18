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
exports.ReconciliationModule = exports.ReconciliationController = void 0;
const common_1 = require("@nestjs/common");
const audit_action_decorator_1 = require("../audit/audit-action.decorator");
const audit_module_1 = require("../audit/audit.module");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const db_module_1 = require("../db/db.module");
const provisioning_module_1 = require("./provisioning.module");
const reconciliation_service_1 = require("./reconciliation.service");
// DSN-1/API-59 (xem và chạy), SPEC-2/P-07, SPEC-1/R-16: chỉ admin. Xác nhận (acknowledge) là TK-33.
let ReconciliationController = class ReconciliationController {
    reconciliation;
    constructor(reconciliation) {
        this.reconciliation = reconciliation;
    }
    latest() {
        return this.reconciliation.latest();
    }
    // 202 {run_id}: lượt đã ghi xong khi trả lời. SPEC-2/R-23: audit do decorator ghi.
    async run() {
        return { run_id: await this.reconciliation.run('manual') };
    }
    // 200 {stored_load mới}; 409 ALREADY_ACKNOWLEDGED; audit target là :id của dòng.
    acknowledge(id, request) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            throw (0, session_guard_1.unauthorized)();
        return this.reconciliation.acknowledge(id, session.accountId);
    }
};
exports.ReconciliationController = ReconciliationController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], ReconciliationController.prototype, "latest", null);
__decorate([
    (0, common_1.Post)('run'),
    (0, common_1.HttpCode)(202),
    (0, audit_action_decorator_1.AuditAction)('reconciliation_run'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], ReconciliationController.prototype, "run", null);
__decorate([
    (0, common_1.Post)('items/:id/acknowledge'),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('reconciliation_acknowledge'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], ReconciliationController.prototype, "acknowledge", null);
exports.ReconciliationController = ReconciliationController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/reconciliation'),
    __metadata("design:paramtypes", [reconciliation_service_1.ReconciliationService])
], ReconciliationController);
// Module đủ để nối vào AppModule khi nối ProvisioningModule (provisioning.module.ts ngoài Files của TK-32). AlertSender là @Optional: module chủ phải cấp nó.
let ReconciliationModule = class ReconciliationModule {
};
exports.ReconciliationModule = ReconciliationModule;
exports.ReconciliationModule = ReconciliationModule = __decorate([
    (0, common_1.Module)({
        imports: [db_module_1.DbModule, audit_module_1.AuditModule, provisioning_module_1.ProvisioningModule],
        controllers: [ReconciliationController],
        providers: [reconciliation_service_1.ReconciliationService],
        exports: [reconciliation_service_1.ReconciliationService],
    })
], ReconciliationModule);
