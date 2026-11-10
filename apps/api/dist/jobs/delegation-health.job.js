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
Object.defineProperty(exports, "__esModule", { value: true });
exports.DelegationHealthJob = void 0;
const common_1 = require("@nestjs/common");
const delegation_check_service_1 = require("../health/delegation-check.service");
const hub_reachability_service_1 = require("../health/hub-reachability.service");
// SPEC-2/R-16, SPEC-2/AC-110, DSN-1/RZ-37: health check delegation hằng ngày lúc 02:00 giờ công ty, rồi ghi dấu hub không truy cập được bằng cùng hàm với
// lượt chạy tay (nguồn 'auto' để chuỗi lỗi Gmail đếm chung). Chạy bù lượt lỡ lúc khởi động (DEC-06).
let DelegationHealthJob = class DelegationHealthJob {
    check;
    reachability;
    name = 'delegation-health';
    schedule = '0 2 * * *';
    catchUp = true;
    constructor(check, reachability) {
        this.check = check;
        this.reachability = reachability;
    }
    async run({ logger }) {
        // Google chưa nối (PLAN-3/TK-51): lỗi để không ghi job_run, lượt này còn được chạy bù khi đã nối.
        if (!this.check.available)
            throw new Error('Google chưa được nối, không chạy được health check delegation');
        const { results } = await this.check.run();
        await this.reachability.applyDelegationResults('auto', results);
        logger.info({ failed: results.filter((result) => !result.ok).length, total: results.length }, 'Đã kiểm delegation hằng ngày');
    }
};
exports.DelegationHealthJob = DelegationHealthJob;
exports.DelegationHealthJob = DelegationHealthJob = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [delegation_check_service_1.DelegationCheckService,
        hub_reachability_service_1.HubReachabilityService])
], DelegationHealthJob);
