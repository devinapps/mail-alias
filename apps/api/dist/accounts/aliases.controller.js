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
exports.AliasesController = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const audit_action_decorator_1 = require("../audit/audit-action.decorator");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const account_repository_1 = require("./account.repository");
const create_account_validator_1 = require("./create-account.validator");
const alias_resend_service_1 = require("../provisioning/alias-resend.service");
const alias_provisioning_service_1 = require("../provisioning/alias-provisioning.service");
const ports_1 = require("./ports");
// DSN-1/API-31: body {address, display_name, hub_id, password}. Mọi giá trị được kiểm trong CreateAccountValidator để MỌI lỗi (kể cả sai kiểu hay thiếu trường)
// về chung một phản hồi 400 (SPEC-2/R-02); DTO chỉ khai tên trường để ValidationPipe toàn cục (whitelist + forbidNonWhitelisted) không chặn
// trước và vẫn từ chối trường thừa (role, isAdmin, ...).
class CreateAliasDto {
    address;
    display_name;
    hub_id;
    password;
}
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], CreateAliasDto.prototype, "address", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], CreateAliasDto.prototype, "display_name", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], CreateAliasDto.prototype, "hub_id", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], CreateAliasDto.prototype, "password", void 0);
// DSN-1/API-33: không có input; `hub_id` tùy chọn chỉ để nhận ra yêu cầu đổi hub (bị từ chối, SPEC-2/R-04).
class RetryAliasDto {
    hub_id;
}
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], RetryAliasDto.prototype, "hub_id", void 0);
const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';
// SPEC-2/P-02, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh từ chối; target là địa chỉ đã chuẩn hóa.
let AliasesController = class AliasesController {
    validator;
    createAccount;
    provisioning;
    resender;
    constructor(validator, createAccount, provisioning, resender) {
        this.validator = validator;
        this.createAccount = createAccount;
        this.provisioning = provisioning;
        this.resender = resender;
    }
    async create(body) {
        // SPEC-2/R-02, DSN-1/RZ-23: kiểm trước mọi INSERT và mọi lời gọi Google; sai thì một 400 gom mọi lỗi.
        const checked = this.validator.validate('alias', body);
        if (!checked.ok)
            throw (0, create_account_validator_1.invalidAccountInput)(checked.errors);
        const creator = this.createAccount ?? this.provisioning;
        if (creator === undefined)
            throw new error_codes_1.AppError(NOT_IMPLEMENTED_CODE, 501);
        const { address, displayName, password, hubId } = checked.value;
        return creator.createAlias({ address, displayName, password, hubId: hubId });
    }
    // DSN-1/API-33, SPEC-2/R-04, R-23: gửi lại cấp phát; audit target mặc định là :id.
    retry(id, body) {
        if (this.resender === undefined)
            throw new error_codes_1.AppError(NOT_IMPLEMENTED_CODE, 501);
        // hub_id không phải chuỗi cũng là yêu cầu đổi hub: so khớp nghiêm ngặt trong service nên truyền nguyên giá trị.
        return this.resender.resend(id, body?.hub_id);
    }
};
exports.AliasesController = AliasesController;
__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(202),
    (0, audit_action_decorator_1.AuditAction)('create_alias', {
        target: (request) => {
            const address = request.body?.address;
            return typeof address === 'string' ? (0, account_repository_1.normalizeAddress)(address) : undefined;
        },
    }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateAliasDto]),
    __metadata("design:returntype", Promise)
], AliasesController.prototype, "create", null);
__decorate([
    (0, common_1.Post)(':id/retry'),
    (0, common_1.HttpCode)(202),
    (0, audit_action_decorator_1.AuditAction)('retry_alias'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, RetryAliasDto]),
    __metadata("design:returntype", Promise)
], AliasesController.prototype, "retry", null);
exports.AliasesController = AliasesController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/aliases'),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(ports_1.CREATE_ACCOUNT_PORT)),
    __param(2, (0, common_1.Optional)()),
    __param(2, (0, common_1.Inject)(alias_provisioning_service_1.AliasProvisioningService)),
    __param(3, (0, common_1.Optional)()),
    __param(3, (0, common_1.Inject)(alias_resend_service_1.AliasResendService)),
    __metadata("design:paramtypes", [create_account_validator_1.CreateAccountValidator, Object, alias_provisioning_service_1.AliasProvisioningService,
        alias_resend_service_1.AliasResendService])
], AliasesController);
