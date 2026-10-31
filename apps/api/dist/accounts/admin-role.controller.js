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
exports.AdminRoleController = void 0;
const common_1 = require("@nestjs/common");
const client_ip_1 = require("../auth/client-ip");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const admin_role_service_1 = require("./admin-role.service");
const admin_role_dto_1 = require("./dto/admin-role.dto");
// SPEC-1/R-16: @Roles('admin'), alias nhận 403.
let AdminRoleController = class AdminRoleController {
    service;
    clientIp;
    constructor(service, clientIp) {
        this.service = service;
        this.clientIp = clientIp;
    }
    grant(id, dto, request) {
        return this.service.grant(this.actor(request), id, dto.confirmed, this.clientIp.resolve(request));
    }
    revoke(id, request) {
        return this.service.revoke(this.actor(request), id, this.clientIp.resolve(request));
    }
    actor(request) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            throw (0, session_guard_1.unauthorized)();
        return session.accountId;
    }
};
exports.AdminRoleController = AdminRoleController;
__decorate([
    (0, common_1.Post)(':id/admin-role'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, admin_role_dto_1.GrantAdminRoleDto, Object]),
    __metadata("design:returntype", void 0)
], AdminRoleController.prototype, "grant", null);
__decorate([
    (0, common_1.Delete)(':id/admin-role'),
    (0, common_1.HttpCode)(200),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", void 0)
], AdminRoleController.prototype, "revoke", null);
exports.AdminRoleController = AdminRoleController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/accounts'),
    __metadata("design:paramtypes", [admin_role_service_1.AdminRoleService,
        client_ip_1.ClientIpResolver])
], AdminRoleController);
