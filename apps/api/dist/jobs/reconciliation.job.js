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
exports.ReconciliationJob = void 0;
const common_1 = require("@nestjs/common");
const reconciliation_service_1 = require("../provisioning/reconciliation.service");
// SPEC-2/R-14, SPEC-2/AC-110, DSN-1/RZ-35: đối soát hằng ngày lúc 02:00 giờ công ty (lịch có giờ cố định nên scheduler tính theo múi giờ công ty).
// Chạy bù lượt lỡ lúc khởi động (DEC-06): báo cáo đối soát chỉ đọc nên chạy muộn không gây hại. Lỗi Google thì job lỗi, không ghi job_run, lần khởi động sau chạy bù.
let ReconciliationJob = class ReconciliationJob {
    service;
    name = 'reconciliation';
    schedule = '0 2 * * *';
    catchUp = true;
    constructor(service) {
        this.service = service;
    }
    async run({ logger }) {
        const runId = await this.service.run('daily');
        logger.info({ runId }, 'Đã đối soát hằng ngày');
    }
};
exports.ReconciliationJob = ReconciliationJob;
exports.ReconciliationJob = ReconciliationJob = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [reconciliation_service_1.ReconciliationService])
], ReconciliationJob);
