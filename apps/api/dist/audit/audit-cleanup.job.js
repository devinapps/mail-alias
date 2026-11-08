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
exports.AuditCleanupJob = void 0;
const common_1 = require("@nestjs/common");
const session_service_1 = require("../auth/session.service");
const config_module_1 = require("../common/config/config.module");
const audit_cleanup_repository_1 = require("./audit-cleanup.repository");
// SPEC-1/R-19, DSN-1/RZ-19: job ngày xóa bản ghi audit đủ một năm. Lịch có giờ cố định nên scheduler tính theo múi giờ công ty; chạy bù lượt lỡ (DEC-06):
// xóa muộn một ngày chỉ giữ bản ghi lâu hơn một ngày, nên chạy bù là đủ. Không chạm security_history (giữ suốt đời tài khoản, SPEC-1/R-15).
let AuditCleanupJob = class AuditCleanupJob {
    repository;
    clock;
    config;
    name = 'audit-cleanup';
    schedule = '30 2 * * *';
    catchUp = true;
    constructor(repository, clock, config) {
        this.repository = repository;
        this.clock = clock;
        this.config = config;
    }
    async run({ logger }) {
        const now = this.clock.now();
        const timezone = this.config.company.timezone;
        const deleted = await this.repository.deleteExpired(now, timezone);
        const announcements = await this.repository.deleteExpiredAnnouncements(now, timezone);
        logger.info({ deleted, announcements }, 'Đã dọn bản ghi audit và thông báo đủ một năm');
    }
};
exports.AuditCleanupJob = AuditCleanupJob;
exports.AuditCleanupJob = AuditCleanupJob = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __param(2, (0, common_1.Inject)(config_module_1.CONFIG)),
    __metadata("design:paramtypes", [audit_cleanup_repository_1.AuditCleanupRepository, Object, Object])
], AuditCleanupJob);
