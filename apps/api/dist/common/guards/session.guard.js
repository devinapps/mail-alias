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
exports.SessionGuard = exports.SESSION_READER = exports.Public = exports.PUBLIC_ROUTE = void 0;
exports.getSession = getSession;
exports.unauthorized = unauthorized;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const error_codes_1 = require("../errors/error-codes");
// SPEC-1/R-06, DSN-1/RZ-06: guard phiên là mặc định cho mọi route; chỉ route gắn @Public() được miễn.
exports.PUBLIC_ROUTE = 'mailAlias:public';
const Public = () => (0, common_1.SetMetadata)(exports.PUBLIC_ROUTE, true);
exports.Public = Public;
const ROLES = ['admin', 'alias'];
exports.SESSION_READER = Symbol('SESSION_READER');
const SESSION_KEY = Symbol('mailAlias:session');
function getSession(request) {
    return request[SESSION_KEY];
}
function isSession(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const { accountId, role } = value;
    return typeof accountId === 'string' && accountId !== '' && typeof role === 'string' && ROLES.includes(role);
}
function unauthorized() {
    return new error_codes_1.AppError(error_codes_1.ErrorCode.UNAUTHORIZED, 401);
}
// Từ chối khi chưa có cổng đọc phiên, khi cổng không trả phiên hay trả phiên sai hình dạng (fail-closed). Lỗi của cổng đọc truyền nguyên ra bộ lọc lỗi (500, không lộ chi tiết).
let SessionGuard = class SessionGuard {
    reflector;
    reader;
    constructor(reflector, reader) {
        this.reflector = reflector;
        this.reader = reader;
    }
    async canActivate(context) {
        // SPEC-1/R-06: chỉ route @Public() được miễn.
        if (this.reflector.getAllAndOverride(exports.PUBLIC_ROUTE, [context.getHandler(), context.getClass()]) === true) {
            return true;
        }
        if (!this.reader)
            throw unauthorized();
        const request = context.switchToHttp().getRequest();
        const session = await this.reader.read(request);
        if (!isSession(session))
            throw unauthorized();
        request[SESSION_KEY] = { accountId: session.accountId, role: session.role, mustChangePassword: session.mustChangePassword === true };
        return true;
    }
};
exports.SessionGuard = SessionGuard;
exports.SessionGuard = SessionGuard = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(exports.SESSION_READER)),
    __metadata("design:paramtypes", [core_1.Reflector, Object])
], SessionGuard);
