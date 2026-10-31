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
exports.MustChangePasswordGuard = exports.AllowWhenMustChange = exports.ALLOW_WHEN_MUST_CHANGE = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const error_codes_1 = require("../common/errors/error-codes");
const session_guard_1 = require("../common/guards/session.guard");
// SPEC-1/R-14, DSN-1/API-17: tài khoản phải đổi mật khẩu chỉ dùng được xem phiên (API-03), đổi mật khẩu (API-04), lịch sử bảo mật (API-05) và
// đăng xuất (API-02, route công khai); mọi route khác 403. Route được phép khai bằng decorator này, không bằng danh sách đường dẫn.
exports.ALLOW_WHEN_MUST_CHANGE = 'mailAlias:allowWhenMustChange';
const AllowWhenMustChange = () => (0, common_1.SetMetadata)(exports.ALLOW_WHEN_MUST_CHANGE, true);
exports.AllowWhenMustChange = AllowWhenMustChange;
// Chạy sau SessionGuard (cần phiên trên request); route công khai không có phiên nên đi qua. Cờ đọc từ account ở mỗi request.
// Cùng mã 403 với từ chối vai trò (SPEC-1/R-16).
let MustChangePasswordGuard = class MustChangePasswordGuard {
    reflector;
    constructor(reflector) {
        this.reflector = reflector;
    }
    canActivate(context) {
        const session = (0, session_guard_1.getSession)(context.switchToHttp().getRequest());
        if (session?.mustChangePassword !== true)
            return true;
        if (this.reflector.getAllAndOverride(exports.ALLOW_WHEN_MUST_CHANGE, [context.getHandler(), context.getClass()]) === true)
            return true;
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.FORBIDDEN, 403);
    }
};
exports.MustChangePasswordGuard = MustChangePasswordGuard;
exports.MustChangePasswordGuard = MustChangePasswordGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.Reflector])
], MustChangePasswordGuard);
