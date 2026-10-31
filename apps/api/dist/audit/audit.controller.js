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
exports.AuditController = void 0;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const audit_query_service_1 = require("./audit-query.service");
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const badRequest = () => new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
// Số nguyên thập phân thuần trong khoảng; sai thì 400 (không đoán).
function integer(raw, fallback, min, max) {
    if (raw === undefined)
        return fallback;
    if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw))
        throw badRequest();
    const value = Number(raw);
    if (value < min || value > max)
        throw badRequest();
    return value;
}
// Ngày YYYY-MM-DD có thật trên lịch (2026-02-30 bị từ chối).
function day(raw) {
    if (raw === undefined)
        return undefined;
    if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw))
        throw badRequest();
    const parsed = new Date(`${raw}T00:00:00Z`);
    // PostgreSQL date không có năm 0: từ chối trước khi tới DB để không thành 500.
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw || Number(raw.slice(0, 4)) < 1)
        throw badRequest();
    return raw;
}
// SPEC-1/R-16, P-07: chỉ admin xem; alias nhận 403 từ RolesGuard. Không có route sửa hay xóa (PUT, PATCH, DELETE, POST đều 404, SPEC-1/R-19).
let AuditController = class AuditController {
    audit;
    constructor(audit) {
        this.audit = audit;
    }
    list(account, from, to, limit, offset) {
        if (account !== undefined && (typeof account !== 'string' || (0, account_repository_1.normalizeAddress)(account) === ''))
            throw badRequest();
        const fromDay = day(from);
        const toDay = day(to);
        if (fromDay !== undefined && toDay !== undefined && fromDay > toDay)
            throw badRequest();
        return this.audit.list({
            account: account === undefined ? undefined : (0, account_repository_1.normalizeAddress)(account),
            from: fromDay,
            to: toDay,
            limit: integer(limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
            offset: integer(offset, 0, 0, 1_000_000_000),
        });
    }
};
exports.AuditController = AuditController;
__decorate([
    (0, common_1.Get)('audit'),
    __param(0, (0, common_1.Query)('account')),
    __param(1, (0, common_1.Query)('from')),
    __param(2, (0, common_1.Query)('to')),
    __param(3, (0, common_1.Query)('limit')),
    __param(4, (0, common_1.Query)('offset')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object, Object, Object]),
    __metadata("design:returntype", Promise)
], AuditController.prototype, "list", null);
exports.AuditController = AuditController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin'),
    __metadata("design:paramtypes", [audit_query_service_1.AuditQueryService])
], AuditController);
