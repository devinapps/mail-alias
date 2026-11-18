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
exports.ReadStateController = void 0;
const common_1 = require("@nestjs/common");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
const read_state_service_1 = require("./read-state.service");
// DSN-1/API-63, API-64. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject cho AliasIsolationGuard tra (alias_id, threadId) trước handler; id không thuộc alias,
// không tồn tại hay sai định dạng nhận cùng 404 "not found" ở đó. SPEC-3/R-29: @Roles('alias') cho các lớp còn lại.
let ReadStateController = class ReadStateController {
    readState;
    constructor(readState) {
        this.readState = readState;
    }
    async read(request, threadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.readState.markRead(session, threadId);
    }
    async unread(request, threadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.readState.markUnread(session, threadId);
    }
};
exports.ReadStateController = ReadStateController;
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.thread, 'threadId'),
    (0, common_1.HttpCode)(204),
    (0, common_1.Post)('threads/:threadId/read'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('threadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ReadStateController.prototype, "read", null);
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.thread, 'threadId'),
    (0, common_1.HttpCode)(204),
    (0, common_1.Post)('threads/:threadId/unread'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('threadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ReadStateController.prototype, "unread", null);
exports.ReadStateController = ReadStateController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail'),
    __metadata("design:paramtypes", [read_state_service_1.ReadStateService])
], ReadStateController);
