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
exports.LimitsController = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../config/config.module");
// DSN-1/API-91: bốn giới hạn byte đọc từ cùng khóa `limits.*` của backend (DM-38..DM-41); 401 do SessionGuard toàn cục.
let LimitsController = class LimitsController {
    config;
    constructor(config) {
        this.config = config;
    }
    // SPEC-4/R-08
    limits() {
        const { limits } = this.config;
        return {
            attachmentPerMailBytes: limits.attachment_per_mail_bytes,
            driveUploadBytes: limits.drive_upload_bytes,
            unsentUploadPerAliasBytes: limits.unsent_upload_per_alias_bytes,
            driveQuotaPerAliasBytes: limits.drive_quota_per_alias_bytes,
        };
    }
};
exports.LimitsController = LimitsController;
__decorate([
    (0, common_1.Get)('limits'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], LimitsController.prototype, "limits", null);
exports.LimitsController = LimitsController = __decorate([
    (0, common_1.Controller)('api/config'),
    __param(0, (0, common_1.Inject)(config_module_1.CONFIG)),
    __metadata("design:paramtypes", [Object])
], LimitsController);
