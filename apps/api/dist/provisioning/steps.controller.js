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
exports.StepsController = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const roles_guard_1 = require("../common/guards/roles.guard");
const provisioning_step_repository_1 = require("./provisioning-step.repository");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// DSN-1/API-34, SPEC-2/R-04, SPEC-2/DF-05: kết quả từng bước của một alias. Route chỉ đọc nên không gắn @AuditAction.
let StepsController = class StepsController {
    steps;
    constructor(steps) {
        this.steps = steps;
    }
    async list(id) {
        if (!UUID.test(id) || !(await this.steps.accountExists(id)))
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
        const rows = await this.steps.list(id);
        return { steps: rows.map((row) => ({ step: row.step, status: row.status, error: row.error_text, first_call_at: row.first_call_at })) };
    }
};
exports.StepsController = StepsController;
__decorate([
    (0, common_1.Get)(':id/steps'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], StepsController.prototype, "list", null);
exports.StepsController = StepsController = __decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Controller)('api/admin/aliases'),
    __param(0, (0, common_1.Inject)(provisioning_step_repository_1.ProvisioningStepRepository)),
    __metadata("design:paramtypes", [provisioning_step_repository_1.ProvisioningStepRepository])
], StepsController);
