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
exports.SecurityHistoryController = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const must_change_password_guard_1 = require("./must-change-password.guard");
const security_history_service_1 = require("./security-history.service");
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
// Tham số phân trang là số nguyên thập phân thuần; sai thì 400 (không đoán).
function integer(raw, fallback, min, max) {
    if (raw === undefined)
        return fallback;
    if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw))
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
    const value = Number(raw);
    if (value < min || value > max)
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
    return value;
}
let SecurityHistoryController = class SecurityHistoryController {
    history;
    constructor(history) {
        this.history = history;
    }
    // DSN-1/API-05, SPEC-1/R-15: mỗi người luôn xem được lịch sử của chính mình, kể cả khi phải đổi mật khẩu (SPEC-1/R-14).
    async mine(request, limit, offset) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            throw (0, session_guard_1.unauthorized)();
        return this.history.list(session.accountId, integer(limit, DEFAULT_LIMIT, 1, MAX_LIMIT), integer(offset, 0, 0, 1_000_000_000));
    }
    // DSN-1/API-06, SPEC-1/R-17: không ai (kể cả admin) xem lịch sử bảo mật của người khác; admin chỉ thấy việc của họ trong nhật ký audit. Luôn 403.
    // Alias gọi route này nhận 403 từ RolesGuard trước khi tới đây.
    forbidden() {
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.FORBIDDEN, 403);
    }
};
exports.SecurityHistoryController = SecurityHistoryController;
__decorate([
    (0, must_change_password_guard_1.AllowWhenMustChange)(),
    (0, common_1.Get)('me/security-history'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)('limit')),
    __param(2, (0, common_1.Query)('offset')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], SecurityHistoryController.prototype, "mine", null);
__decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Get)('admin/accounts/:id/security-history'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], SecurityHistoryController.prototype, "forbidden", null);
exports.SecurityHistoryController = SecurityHistoryController = __decorate([
    (0, common_1.Controller)('api'),
    __metadata("design:paramtypes", [security_history_service_1.SecurityHistoryService])
], SecurityHistoryController);
