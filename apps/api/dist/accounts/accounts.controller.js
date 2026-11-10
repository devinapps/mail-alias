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
exports.AccountsController = void 0;
const common_1 = require("@nestjs/common");
const audit_action_decorator_1 = require("../audit/audit-action.decorator");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const account_delete_service_1 = require("./account-delete.service");
const account_state_service_1 = require("./account-state.service");
const accounts_repository_1 = require("./accounts.repository");
const account_list_dto_1 = require("./dto/account-list.dto");
// SPEC-2/P-01, SPEC-1/R-16: @Roles('admin'), alias nhận 403.
let AccountsController = class AccountsController {
    repository;
    state;
    deleter;
    constructor(repository, state, deleter) {
        this.repository = repository;
        this.state = state;
        this.deleter = deleter;
    }
    // DSN-1/API-30
    list(query) {
        return this.repository.list(query.page === undefined ? 1 : Number(query.page), query.filter);
    }
    // DSN-1/API-35, SPEC-2/P-03, R-23: tắt login; audit do decorator ghi (route này không tự gọi AuditService).
    disable(id, request) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            throw (0, session_guard_1.unauthorized)();
        // SPEC-2/R-10: actor để từ chối tự tắt.
        return this.state.disable(id, session.accountId);
    }
    // DSN-1/API-36, SPEC-2/P-03, R-23: bật lại login.
    enable(id) {
        return this.state.enable(id);
    }
    // DSN-1/API-37, SPEC-2/F-02, R-08: xóa alias hay login; X-Confirm-Address phải là địa chỉ đích. Audit do decorator ghi (target mặc định là :id).
    delete(id, confirm, request) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            throw (0, session_guard_1.unauthorized)();
        if (this.deleter === undefined)
            throw new error_codes_1.AppError('NOT_IMPLEMENTED', 501);
        return this.deleter.delete(session.accountId, id, confirm);
    }
};
exports.AccountsController = AccountsController;
__decorate([
    (0, common_1.Get)(),
    __param(0, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [account_list_dto_1.AccountListQueryDto]),
    __metadata("design:returntype", Promise)
], AccountsController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(':id/disable'),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('account_disable'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AccountsController.prototype, "disable", null);
__decorate([
    (0, common_1.Post)(':id/enable'),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('account_enable'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AccountsController.prototype, "enable", null);
__decorate([
    (0, common_1.Delete)(':id'),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('account_delete'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Headers)('x-confirm-address')),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], AccountsController.prototype, "delete", null);
exports.AccountsController = AccountsController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/accounts'),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [accounts_repository_1.AccountListRepository,
        account_state_service_1.AccountStateService,
        account_delete_service_1.AccountDeleteService])
], AccountsController);
