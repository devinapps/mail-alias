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
exports.ThreadActionsController = exports.TrashBodyDto = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
const mail_view_1 = require("./mail-view");
const thread_actions_service_1 = require("./thread-actions.service");
// DSN-1/API-65: view hiện tại của hội thoại; xóa chỉ áp thư của alias ở view đó (SPEC-3/R-17).
class TrashBodyDto {
    view;
}
exports.TrashBodyDto = TrashBodyDto;
__decorate([
    (0, class_validator_1.IsIn)(mail_view_1.MAIL_VIEWS),
    __metadata("design:type", String)
], TrashBodyDto.prototype, "view", void 0);
// DSN-1/API-65, API-66, API-67. SPEC-3/R-17: không có route xóa vĩnh viễn nào. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject tra (alias_id, threadId) trước handler.
// SPEC-3/R-29: @Roles('alias').
let ThreadActionsController = class ThreadActionsController {
    actions;
    constructor(actions) {
        this.actions = actions;
    }
    trash(request, threadId, body) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        return this.actions.trash(session, threadId, body.view);
    }
    async restore(request, threadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.actions.restore(session, threadId);
    }
    // DSN-1/API-68, SPEC-3/R-18: 409 khi hội thoại không có thư ở Spam.
    async notSpam(request, threadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.actions.notSpam(session, threadId);
    }
    // DSN-1/API-69, SPEC-3/R-26: 409 khi hội thoại không có thư ở Imported.
    async moveToInbox(request, threadId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.actions.moveToInbox(session, threadId);
    }
    // Token ký gắn alias và hội thoại, nên không qua @IsolatedObject: service trả 404 cùng nội dung cho token sai hay của alias khác.
    async undo(request, undoToken) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.actions.undo(session, undoToken);
    }
};
exports.ThreadActionsController = ThreadActionsController;
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.thread, 'threadId'),
    (0, common_1.HttpCode)(200),
    (0, common_1.Post)('threads/:threadId/trash'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('threadId')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, TrashBodyDto]),
    __metadata("design:returntype", Promise)
], ThreadActionsController.prototype, "trash", null);
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.thread, 'threadId'),
    (0, common_1.HttpCode)(204),
    (0, common_1.Post)('threads/:threadId/restore'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('threadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ThreadActionsController.prototype, "restore", null);
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.thread, 'threadId'),
    (0, common_1.HttpCode)(204),
    (0, common_1.Post)('threads/:threadId/not-spam'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('threadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ThreadActionsController.prototype, "notSpam", null);
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.thread, 'threadId'),
    (0, common_1.HttpCode)(204),
    (0, common_1.Post)('threads/:threadId/move-to-inbox'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('threadId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ThreadActionsController.prototype, "moveToInbox", null);
__decorate([
    (0, common_1.HttpCode)(204),
    (0, common_1.Post)('undo/:undoToken'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('undoToken')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ThreadActionsController.prototype, "undo", null);
exports.ThreadActionsController = ThreadActionsController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail'),
    __metadata("design:paramtypes", [thread_actions_service_1.ThreadActionsService])
], ThreadActionsController);
