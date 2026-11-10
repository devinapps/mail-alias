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
var AnnouncementsSendingModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnnouncementsSendingModule = exports.AnnouncementStatusController = exports.AnnouncementsController = exports.AnnouncementRecipients = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const audit_action_decorator_1 = require("../../audit/audit-action.decorator");
const audit_module_1 = require("../../audit/audit.module");
const error_codes_1 = require("../../common/errors/error-codes");
const roles_guard_1 = require("../../common/guards/roles.guard");
const session_guard_1 = require("../../common/guards/session.guard");
const db_module_1 = require("../../db/db.module");
const announcement_sender_service_1 = require("./announcement-sender.service");
const linked_mailbox_checker_1 = require("./linked-mailbox.checker");
const linked_mailbox_startup_1 = require("./linked-mailbox.startup");
const announcement_validator_1 = require("./announcement.validator");
// DSN-1/API-56: body {subject, body, confirm, retry_of?}. Mọi giá trị được kiểm trong AnnouncementValidator (sai kiểu hay thiếu coi như rỗng); DTO chỉ khai
// tên trường để ValidationPipe toàn cục (whitelist + forbidNonWhitelisted) không chặn trước và vẫn từ chối trường thừa.
class AnnouncementDto {
    subject;
    body;
    confirm;
    retry_of;
}
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], AnnouncementDto.prototype, "subject", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], AnnouncementDto.prototype, "body", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], AnnouncementDto.prototype, "confirm", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], AnnouncementDto.prototype, "retry_of", void 0);
// DSN-1/RZ-38: N = DISTINCT lower(address) WHERE state = 'enabled' AND role = 'alias'. Admin, alias disabled, setup_incomplete và cleanup_pending không được đếm.
let AnnouncementRecipients = class AnnouncementRecipients {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async count() {
        const { rows } = await this.pool.query("SELECT count(DISTINCT lower(address)) AS n FROM account WHERE state = 'enabled' AND role = 'alias'");
        return Number(rows[0].n);
    }
};
exports.AnnouncementRecipients = AnnouncementRecipients;
exports.AnnouncementRecipients = AnnouncementRecipients = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], AnnouncementRecipients);
const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';
// SPEC-2/P-08, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh từ chối; target là actor
// (tiêu đề và nội dung không bao giờ vào audit hay log).
let AnnouncementsController = class AnnouncementsController {
    validator;
    recipients;
    sender;
    constructor(validator, recipients, sender) {
        this.validator = validator;
        this.recipients = recipients;
        this.sender = sender;
    }
    async announce(dto, request, response) {
        // SPEC-2/R-17, DSN-1/RZ-38: bảng quyết định theo thứ tự hàng; đầu vào sai thì từ chối trước khi đếm, trước mọi INSERT và mọi lời gọi Google.
        const checked = this.validator.validate(dto);
        if (!checked.ok)
            throw (0, announcement_validator_1.announcementRejected)(checked.code);
        const n = await this.recipients.count();
        if (n === 0)
            throw (0, announcement_validator_1.announcementRejected)(announcement_validator_1.ANNOUNCEMENT_NO_RECIPIENTS);
        // Chỉ confirm === true mới đi tiếp tới việc gửi; mọi giá trị khác (thiếu, false, sai kiểu) chỉ hỏi xác nhận nên không bao giờ gửi nhầm.
        // DSN-1/API-56 confirm=true: 202 {announcement_id}; việc gửi do AnnouncementSender (PLAN-3/TK-23). Thiếu người gửi thì 501, không ghi gì và không gọi Google.
        if (dto.confirm === true) {
            if (this.sender === undefined)
                throw new error_codes_1.AppError(NOT_IMPLEMENTED_CODE, 501);
            const announcementId = await this.sender.start((0, session_guard_1.getSession)(request).accountId, checked.value.subject, checked.value.body, dto.retry_of);
            response.status(202);
            return { announcement_id: announcementId };
        }
        return { n, prompt: `Gửi ${checked.value.subject} tới ${n} alias?` };
    }
};
exports.AnnouncementsController = AnnouncementsController;
__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(200),
    (0, audit_action_decorator_1.AuditAction)('send_announcement'),
    __param(0, (0, common_1.Body)()),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [AnnouncementDto, Object, Object]),
    __metadata("design:returntype", Promise)
], AnnouncementsController.prototype, "announce", null);
exports.AnnouncementsController = AnnouncementsController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/announcements'),
    __param(2, (0, common_1.Optional)()),
    __param(2, (0, common_1.Inject)(announcement_sender_service_1.AnnouncementSender)),
    __metadata("design:paramtypes", [announcement_validator_1.AnnouncementValidator,
        AnnouncementRecipients,
        announcement_sender_service_1.AnnouncementSender])
], AnnouncementsController);
// SPEC-2/P-08, DSN-1/API-57: trạng thái một đợt (không ghi audit: chỉ đọc).
let AnnouncementStatusController = class AnnouncementStatusController {
    sender;
    constructor(sender) {
        this.sender = sender;
    }
    async status(id) {
        if (this.sender === undefined)
            throw new error_codes_1.AppError(NOT_IMPLEMENTED_CODE, 501);
        return this.sender.status(id);
    }
};
exports.AnnouncementStatusController = AnnouncementStatusController;
__decorate([
    (0, common_1.Get)(':id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AnnouncementStatusController.prototype, "status", null);
exports.AnnouncementStatusController = AnnouncementStatusController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/announcements'),
    __param(0, (0, common_1.Optional)()),
    __param(0, (0, common_1.Inject)(announcement_sender_service_1.AnnouncementSender)),
    __metadata("design:paramtypes", [announcement_sender_service_1.AnnouncementSender])
], AnnouncementStatusController);
// PLAN-3/TK-23: AnnouncementsModule (announcements.module.ts, ngoài Files của task) chưa có người gửi. Module này thay nó khi nối vào AppModule:
// `imports` mang module Google (DirectoryClient, GoogleAuthService, GmailMailClient); `providers` mặc định là LinkedMailboxChecker (PLAN-3/TK-22) và
// LinkedMailboxStartup, test thay bằng bản giả.
let AnnouncementsSendingModule = AnnouncementsSendingModule_1 = class AnnouncementsSendingModule {
    static register(options) {
        return {
            module: AnnouncementsSendingModule_1,
            imports: [db_module_1.DbModule, audit_module_1.AuditModule, ...options.imports],
            controllers: [AnnouncementsController, AnnouncementStatusController],
            providers: [announcement_validator_1.AnnouncementValidator, AnnouncementRecipients, announcement_sender_service_1.AnnouncementSender, ...(options.providers ?? [linked_mailbox_checker_1.LinkedMailboxChecker, linked_mailbox_startup_1.LinkedMailboxStartup])],
        };
    }
};
exports.AnnouncementsSendingModule = AnnouncementsSendingModule;
exports.AnnouncementsSendingModule = AnnouncementsSendingModule = AnnouncementsSendingModule_1 = __decorate([
    (0, common_1.Module)({})
], AnnouncementsSendingModule);
