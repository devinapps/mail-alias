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
exports.ThreadListController = void 0;
const common_1 = require("@nestjs/common");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const mail_view_1 = require("./mail-view");
const thread_list_service_1 = require("./thread-list.service");
// DSN-1/API-60. SPEC-3/R-29, DSN-1/RZ-16: @Roles('alias') nên phiên admin nhận 403 từ RolesGuard (lý do admin_has_no_mailbox) trước khi vào handler.
let ThreadListController = class ThreadListController {
    threads;
    constructor(threads) {
        this.threads = threads;
    }
    list(request, query) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        return this.threads.list(session, query.view, query.cursor);
    }
};
exports.ThreadListController = ThreadListController;
__decorate([
    (0, common_1.Get)('threads'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, mail_view_1.ThreadListQueryDto]),
    __metadata("design:returntype", Promise)
], ThreadListController.prototype, "list", null);
exports.ThreadListController = ThreadListController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail'),
    __metadata("design:paramtypes", [thread_list_service_1.ThreadListService])
], ThreadListController);
