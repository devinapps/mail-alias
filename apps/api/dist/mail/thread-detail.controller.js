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
exports.ThreadDetailController = exports.ThreadDetailQueryDto = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
const mail_view_1 = require("./mail-view");
const thread_detail_service_1 = require("./thread-detail.service");
// Query của API-61: `view` BẮT BUỘC, cùng năm giá trị với danh sách (MAIL_VIEWS; thiếu hay sai là 400 từ ValidationPipe, như API-60) để chi tiết chỉ dựng từ
// thư của view đang mở. `focus` là id thư: kiểu và định dạng do handler kiểm (sai thì 404 cùng thân như id lạ, SPEC-3/R-04), nên ở đây chỉ khai để
// ValidationPipe (forbidNonWhitelisted) không từ chối nó; mọi query khác bị từ chối 400.
class ThreadDetailQueryDto {
    view;
    focus;
}
exports.ThreadDetailQueryDto = ThreadDetailQueryDto;
__decorate([
    (0, class_validator_1.IsIn)(mail_view_1.MAIL_VIEWS),
    __metadata("design:type", String)
], ThreadDetailQueryDto.prototype, "view", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], ThreadDetailQueryDto.prototype, "focus", void 0);
// DSN-1/API-61, API-62. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject cho AliasIsolationGuard tra (alias_id, id) trước handler; id không thuộc alias,
// không tồn tại hay sai định dạng nhận cùng 404 "not found" ở đó. SPEC-3/R-29: @Roles('alias') cho các lớp còn lại.
let ThreadDetailController = class ThreadDetailController {
    details;
    constructor(details) {
        this.details = details;
    }
    thread(request, threadId, { view, focus }) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        // `view` đã qua ThreadDetailQueryDto (bắt buộc, năm giá trị như danh sách, sai hay thiếu là 400); chi tiết chỉ dựng từ thư của view đó.
        // focus là id thư: có mặt mà không phải một chuỗi không rỗng (rỗng, lặp hay dạng mảng) là id sai định dạng, cùng 404 (SPEC-3/R-04).
        if (focus !== undefined && (typeof focus !== 'string' || focus === ''))
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        return this.details.thread(session, threadId, view, focus);
    }
    body(request, messageId) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        return this.details.body(session, messageId);
    }
};
exports.ThreadDetailController = ThreadDetailController;
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.thread, 'threadId'),
    (0, common_1.Get)('threads/:threadId'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('threadId')),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, ThreadDetailQueryDto]),
    __metadata("design:returntype", Promise)
], ThreadDetailController.prototype, "thread", null);
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.message, 'messageId'),
    (0, common_1.Get)('messages/:messageId/body'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('messageId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], ThreadDetailController.prototype, "body", null);
exports.ThreadDetailController = ThreadDetailController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail'),
    __metadata("design:paramtypes", [thread_detail_service_1.ThreadDetailService])
], ThreadDetailController);
