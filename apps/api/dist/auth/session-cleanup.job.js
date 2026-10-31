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
exports.SessionCleanupJob = void 0;
const common_1 = require("@nestjs/common");
const session_repository_1 = require("./session.repository");
const session_service_1 = require("./session.service");
// DSN-1/RZ-05, SPEC-1/R-05: mỗi giờ xóa phiên `expires_at <= now()`, bảo đảm không còn trong kho quá 24 giờ sau hạn.
// Lịch `0 * * * *` không có giờ cố định nên scheduler tính theo UTC (scheduleTimezone), mốc 08:00:00 UTC là một mốc chạy.
let SessionCleanupJob = class SessionCleanupJob {
    repository;
    clock;
    name = 'session-cleanup';
    schedule = '0 * * * *';
    // Phiên hết hạn không bao giờ được nhận (guard kiểm expires_at), nên lượt lỡ không cần chạy bù: lượt kế dọn luôn.
    catchUp = false;
    constructor(repository, clock) {
        this.repository = repository;
        this.clock = clock;
    }
    async run({ logger }) {
        const deleted = await this.repository.deleteExpired(this.clock.now());
        logger.info({ deleted }, 'Đã dọn phiên hết hạn');
    }
};
exports.SessionCleanupJob = SessionCleanupJob;
exports.SessionCleanupJob = SessionCleanupJob = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __metadata("design:paramtypes", [session_repository_1.SessionRepository, Object])
], SessionCleanupJob);
