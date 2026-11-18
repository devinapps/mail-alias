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
exports.ComposeController = exports.ComposeQueryDto = void 0;
const common_1 = require("@nestjs/common");
const class_validator_1 = require("class-validator");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const roles_guard_1 = require("../common/guards/roles.guard");
const session_guard_1 = require("../common/guards/session.guard");
const compose_prefill_1 = require("./compose-prefill");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
// Query của API-77: `mode` bắt buộc, ba giá trị; sai hay thiếu là 400 từ ValidationPipe.
class ComposeQueryDto {
    mode;
}
exports.ComposeQueryDto = ComposeQueryDto;
__decorate([
    (0, class_validator_1.IsIn)(compose_prefill_1.COMPOSE_MODES),
    __metadata("design:type", String)
], ComposeQueryDto.prototype, "mode", void 0);
// DSN-1/API-77. SPEC-3/R-04, DSN-1/RZ-48: @IsolatedObject cho guard tra sở hữu thư trước handler (404 cùng thân với id lạ). SPEC-3/R-29: @Roles('alias').
let ComposeController = class ComposeController {
    prefills;
    constructor(prefills) {
        this.prefills = prefills;
    }
    compose(request, messageId, { mode }) {
        const session = (0, session_guard_1.getSession)(request);
        if (!session)
            throw (0, session_guard_1.unauthorized)();
        return this.prefills.prefill(session, messageId, mode);
    }
};
exports.ComposeController = ComposeController;
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)(mail_ownership_lookup_1.MAIL_OBJECT.message, 'messageId'),
    (0, common_1.Get)('messages/:messageId/compose'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Param)('messageId')),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String, ComposeQueryDto]),
    __metadata("design:returntype", Promise)
], ComposeController.prototype, "compose", null);
exports.ComposeController = ComposeController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('api/mail'),
    __metadata("design:paramtypes", [compose_prefill_1.ComposePrefillService])
], ComposeController);
