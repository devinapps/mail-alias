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
exports.AdminsController = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const audit_action_decorator_1 = require("../audit/audit-action.decorator");
const roles_guard_1 = require("../common/guards/roles.guard");
const account_repository_1 = require("./account.repository");
const admin_login_service_1 = require("./admin-login.service");
const create_account_validator_1 = require("./create-account.validator");
// DSN-1/API-32: body {address, display_name, password}, không có hub. Mọi giá trị được kiểm trong CreateAccountValidator để mọi lỗi về chung một 400
// (SPEC-2/R-02); DTO chỉ khai tên trường cho ValidationPipe toàn cục (cùng cách với route tạo alias), trường thừa (hub_id, role, ...) vẫn bị từ chối.
class CreateAdminDto {
    address;
    display_name;
    password;
}
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], CreateAdminDto.prototype, "address", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], CreateAdminDto.prototype, "display_name", void 0);
__decorate([
    (0, class_validator_1.Allow)(),
    __metadata("design:type", Object)
], CreateAdminDto.prototype, "password", void 0);
// SPEC-2/P-02, SPEC-1/R-16: @Roles('admin'), alias nhận 403. Audit (SPEC-2/R-23): đúng một bản ghi ở nhánh thành công và ở mọi nhánh từ chối; target là địa chỉ đã chuẩn hóa.
let AdminsController = class AdminsController {
    validator;
    adminLogins;
    constructor(validator, adminLogins) {
        this.validator = validator;
        this.adminLogins = adminLogins;
    }
    // Mã 201 mặc định của POST nên không cần @HttpCode.
    async create(body) {
        // SPEC-2/R-02: cùng kiểm đầu vào như alias nhưng không hub; sai thì một 400 gom mọi lỗi, trước mọi INSERT và mọi lời gọi Google.
        const checked = this.validator.validate('admin', body);
        if (!checked.ok)
            throw (0, create_account_validator_1.invalidAccountInput)(checked.errors);
        return this.adminLogins.create(checked.value);
    }
};
exports.AdminsController = AdminsController;
__decorate([
    (0, common_1.Post)(),
    (0, audit_action_decorator_1.AuditAction)('create_admin', {
        target: (request) => {
            const address = request.body?.address;
            return typeof address === 'string' ? (0, account_repository_1.normalizeAddress)(address) : undefined;
        },
    }),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateAdminDto]),
    __metadata("design:returntype", Promise)
], AdminsController.prototype, "create", null);
exports.AdminsController = AdminsController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/admins'),
    __metadata("design:paramtypes", [create_account_validator_1.CreateAccountValidator,
        admin_login_service_1.AdminLoginService])
], AdminsController);
