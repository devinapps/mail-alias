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
exports.AuthController = void 0;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const session_guard_1 = require("../common/guards/session.guard");
const auth_service_1 = require("./auth.service");
const client_ip_1 = require("./client-ip");
const login_dto_1 = require("./dto/login.dto");
const must_change_password_guard_1 = require("./must-change-password.guard");
const public_decorator_1 = require("./public.decorator");
const reset_notices_service_1 = require("./reset-notices.service");
const session_cookie_1 = require("./session-cookie");
let AuthController = class AuthController {
    auth;
    clientIp;
    accounts;
    notices;
    constructor(auth, clientIp, accounts, notices) {
        this.auth = auth;
        this.clientIp = clientIp;
        this.accounts = accounts;
        this.notices = notices;
    }
    // SPEC-1/R-06: đăng nhập nằm trong danh sách công khai được review.
    async login(dto, request, response) {
        const { cookie, ...body } = await this.auth.login(dto, this.clientIp.resolve(request));
        response.setHeader('Set-Cookie', cookie);
        return body;
    }
    // SPEC-1/R-06: đăng xuất không cần phiên hợp lệ để trình duyệt luôn về được trang đăng nhập; luôn 204 và xóa cookie, sau khi phiên đã bị thu hồi.
    async logout(request, response) {
        await this.auth.logout((0, session_cookie_1.readSessionToken)(request), this.clientIp.resolve(request));
        response.setHeader('Set-Cookie', (0, session_cookie_1.clearedSessionCookie)());
    }
    // DSN-1/API-03: dùng được cả khi phải đổi mật khẩu (client cần biết cờ và thông báo). Không có route nào đóng thông báo (SPEC-1/R-15).
    async session(request) {
        const session = (0, session_guard_1.getSession)(request);
        const account = session === undefined ? null : await this.accounts.findById(session.accountId);
        if (account === null)
            throw (0, session_guard_1.unauthorized)();
        return {
            address: account.address,
            displayName: account.displayName,
            role: account.role,
            mustChangePassword: account.mustChangePassword,
            resetNotices: await this.notices.forAccount(account.id),
        };
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('login'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [login_dto_1.LoginDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.Post)('logout'),
    (0, common_1.HttpCode)(204),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
__decorate([
    (0, must_change_password_guard_1.AllowWhenMustChange)(),
    (0, common_1.Get)('session'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "session", null);
exports.AuthController = AuthController = __decorate([
    (0, common_1.Controller)('api/auth'),
    __metadata("design:paramtypes", [auth_service_1.AuthService,
        client_ip_1.ClientIpResolver,
        account_repository_1.AccountRepository,
        reset_notices_service_1.ResetNoticesService])
], AuthController);
