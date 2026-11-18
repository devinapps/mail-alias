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
exports.AttachmentsController = void 0;
const common_1 = require("@nestjs/common");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const attachment_list_1 = require("./attachment-list");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
// DSN-1/API-78. SPEC-3/R-04, R-20, DSN-1/RZ-48: @IsolatedObject cho AliasIsolationGuard tra thư trước handler (thư của alias khác, id lạ, id sai dạng: 404 cùng thân);
// part không có hoặc không phải đính kèm: 404 ở dịch vụ. SPEC-3/R-29: @Roles('alias').
let AttachmentsController = class AttachmentsController {
    links;
    constructor(links) {
        this.links = links;
    }
    link(request, messageId, attachmentId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        return this.links.createLink(session, messageId, attachmentId);
    }
};
exports.AttachmentsController = AttachmentsController;
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.message, 'messageId'),
    (0, common_1.HttpCode)(200),
    (0, common_1.Post)('messages/:messageId/attachments/:attachmentId/link'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('messageId')),
    __param(2, (0, common_1.Param)('attachmentId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, String]),
    __metadata("design:returntype", Promise)
], AttachmentsController.prototype, "link", null);
exports.AttachmentsController = AttachmentsController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail'),
    __metadata("design:paramtypes", [attachment_list_1.AttachmentLinkService])
], AttachmentsController);
