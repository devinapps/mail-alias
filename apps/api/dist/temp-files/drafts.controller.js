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
exports.DraftsController = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const upload_service_1 = require("./upload.service");
// DSN-1/API-70, API-71. Bản soạn không có bảng riêng (DM-31): draftId chỉ là mã gom các dòng staged_file.
// SPEC-3/R-20: chỉ tệp của alias gọi bị xóa; mã của alias khác không khớp dòng nào nên không đụng gì.
let DraftsController = class DraftsController {
    uploads;
    constructor(uploads) {
        this.uploads = uploads;
    }
    create() {
        return { draftId: (0, node_crypto_1.randomUUID)() };
    }
    async close(request, draftId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        await this.uploads.removeDraft(session.accountId, draftId);
    }
};
exports.DraftsController = DraftsController;
__decorate([
    (0, common_1.Post)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Object)
], DraftsController.prototype, "create", null);
__decorate([
    (0, common_1.Delete)(':draftId'),
    (0, common_1.HttpCode)(204),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('draftId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], DraftsController.prototype, "close", null);
exports.DraftsController = DraftsController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail/drafts'),
    __metadata("design:paramtypes", [upload_service_1.UploadService])
], DraftsController);
