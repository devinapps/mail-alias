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
exports.TemporaryPasswordController = void 0;
const common_1 = require("@nestjs/common");
const client_ip_1 = require("../auth/client-ip");
const session_guard_1 = require("../common/guards/session.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const temporary_password_dto_1 = require("./dto/temporary-password.dto");
const temporary_password_service_1 = require("./temporary-password.service");
// SPEC-1/R-16: @Roles('admin'), alias nhận 403.
let TemporaryPasswordController = class TemporaryPasswordController {
    service;
    clientIp;
    constructor(service, clientIp) {
        this.service = service;
        this.clientIp = clientIp;
    }
    async set(id, dto, request) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            throw (0, session_guard_1.unauthorized)();
        await this.service.set(session.accountId, id, dto.temporaryPassword, this.clientIp.resolve(request));
    }
};
exports.TemporaryPasswordController = TemporaryPasswordController;
__decorate([
    (0, common_1.Post)(':id/temporary-password'),
    (0, common_1.HttpCode)(204),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, temporary_password_dto_1.TemporaryPasswordDto, Object]),
    __metadata("design:returntype", Promise)
], TemporaryPasswordController.prototype, "set", null);
exports.TemporaryPasswordController = TemporaryPasswordController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/accounts'),
    __metadata("design:paramtypes", [temporary_password_service_1.TemporaryPasswordService,
        client_ip_1.ClientIpResolver])
], TemporaryPasswordController);
