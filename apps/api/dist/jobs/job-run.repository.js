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
exports.JobRunRepository = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// Bảng job_run (migration 0009, DSN-1/CMP-13): mỗi lượt job theo lịch đã chạy xong một dòng.
// Không khóa chính, không UNIQUE (xem 0009): gọi record hai lần cho cùng mốc ghi hai dòng; việc chống trùng khi chạy bù
// là của TK-26.
let JobRunRepository = class JobRunRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // scheduled_for là mốc lịch (không phải giờ bắt đầu chạy); finished_at là giờ DB lúc ghi, ngay sau khi job chạy xong.
    async record(job, scheduledFor) {
        await this.pool.query('INSERT INTO job_run (job, scheduled_for, finished_at) VALUES ($1, $2, now())', [
            job,
            scheduledFor,
        ]);
    }
};
exports.JobRunRepository = JobRunRepository;
exports.JobRunRepository = JobRunRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], JobRunRepository);
