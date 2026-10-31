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
exports.RolesGuard = exports.Roles = exports.ROLES_KEY = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const error_codes_1 = require("../errors/error-codes");
const session_guard_1 = require("./session.guard");
// SPEC-1/R-16, DSN-1/RZ-16: @Roles('admin') trên controller /api/admin, @Roles('alias') trên controller mail, lịch, file, tài liệu, SSO.
exports.ROLES_KEY = 'mailAlias:roles';
const Roles = (...roles) => (0, common_1.SetMetadata)(exports.ROLES_KEY, roles);
exports.Roles = Roles;
// Route không gắn @Roles không giới hạn vai trò. Route có @Roles mà không có phiên trên request thì 401 (fail-closed).
// Lý do "login admin không có hộp thư" (SPEC-1/R-16) đi trong details.reason; client dựng câu chữ (TK-20 tới TK-23).
let RolesGuard = class RolesGuard {
    reflector;
    constructor(reflector) {
        this.reflector = reflector;
    }
    canActivate(context) {
        const roles = this.reflector.getAllAndOverride(exports.ROLES_KEY, [context.getHandler(), context.getClass()]);
        if (roles === undefined)
            return true;
        const session = (0, session_guard_1.getSession)(context.switchToHttp().getRequest());
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        if (!roles.includes(session.role)) {
            // SPEC-1/R-16: admin vào route hộp thư (chỉ @Roles('alias')) nhận 403 kèm lý do "login admin không có hộp thư" cho client dựng câu; alias vào route admin
            // nhận 403 thường, cùng mã FORBIDDEN với từ chối do phải đổi mật khẩu.
            const mailboxOnly = roles.length === 1 && roles[0] === 'alias' && session.role === 'admin';
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.FORBIDDEN, 403, mailboxOnly ? { reason: 'admin_has_no_mailbox' } : undefined);
        }
        return true;
    }
};
exports.RolesGuard = RolesGuard;
exports.RolesGuard = RolesGuard = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [core_1.Reflector])
], RolesGuard);
