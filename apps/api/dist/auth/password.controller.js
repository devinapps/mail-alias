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
exports.PasswordController = void 0;
const common_1 = require("@nestjs/common");
const session_guard_1 = require("../common/guards/session.guard");
const client_ip_1 = require("./client-ip");
const change_password_dto_1 = require("./dto/change-password.dto");
const must_change_password_guard_1 = require("./must-change-password.guard");
const password_service_1 = require("./password.service");
const session_cookie_1 = require("./session-cookie");
let PasswordController = class PasswordController {
    passwords;
    clientIp;
    constructor(passwords, clientIp) {
        this.passwords = passwords;
        this.clientIp = clientIp;
    }
    // DSN-1/API-04: cần phiên (SessionGuard toàn cục). 204 khi đổi xong: mọi phiên đã bị xóa nên cookie cũng bị xóa, client về đăng nhập.
    async change(dto, request, response) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            throw (0, session_guard_1.unauthorized)();
        await this.passwords.change(session.accountId, dto, this.clientIp.resolve(request));
        response.setHeader('Set-Cookie', (0, session_cookie_1.clearedSessionCookie)());
    }
};
exports.PasswordController = PasswordController;
__decorate([
    (0, must_change_password_guard_1.AllowWhenMustChange)(),
    (0, common_1.Post)('password'),
    (0, common_1.HttpCode)(204),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [change_password_dto_1.ChangePasswordDto, Object, Object]),
    __metadata("design:returntype", Promise)
], PasswordController.prototype, "change", null);
exports.PasswordController = PasswordController = __decorate([
    (0, common_1.Controller)('api/auth'),
    __metadata("design:paramtypes", [password_service_1.PasswordService,
        client_ip_1.ClientIpResolver])
], PasswordController);
