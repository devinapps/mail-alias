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
exports.AuditJobsModule = exports.AuditAdminModule = exports.AuditModule = void 0;
const common_1 = require("@nestjs/common");
const clock_module_1 = require("../common/clock.module");
const config_module_1 = require("../common/config/config.module");
const logger_1 = require("../common/logging/logger");
const pool_1 = require("../db/pool");
const job_registry_1 = require("../jobs/job-registry");
const jobs_module_1 = require("../jobs/jobs.module");
const audit_cleanup_job_1 = require("./audit-cleanup.job");
const audit_cleanup_repository_1 = require("./audit-cleanup.repository");
const audit_controller_1 = require("./audit.controller");
const audit_query_service_1 = require("./audit-query.service");
const audit_service_1 = require("./audit.service");
// DSN-1/CMP-11. Cần PG_POOL từ DbModule (toàn cục).
let AuditModule = class AuditModule {
};
exports.AuditModule = AuditModule;
exports.AuditModule = AuditModule = __decorate([
    (0, common_1.Module)({
        providers: [audit_service_1.AuditService],
        exports: [audit_service_1.AuditService],
    })
], AuditModule);
// SPEC-1/R-19, DSN-1/API-11: xem nhật ký audit (GET /api/admin/audit). Tách khỏi AuditModule vì cần cấu hình (múi giờ công ty) mà AuditModule
// đứng riêng (ghi audit) thì không. AuthModule nhập module này nên route có trong AppModule.
let AuditAdminModule = class AuditAdminModule {
};
exports.AuditAdminModule = AuditAdminModule;
exports.AuditAdminModule = AuditAdminModule = __decorate([
    (0, common_1.Module)({
        imports: [config_module_1.ConfigModule],
        controllers: [audit_controller_1.AuditController],
        providers: [audit_query_service_1.AuditQueryService],
    })
], AuditAdminModule);
// SPEC-1/R-19, DSN-1/RZ-19: job ngày dọn audit đủ một năm, chạy bằng role dọn audit (kết nối riêng, AUDIT_CLEANUP_DATABASE_URL). Thiếu biến thì không có pool và
// job không được đăng ký (log cảnh báo), thay vì chạy bằng role của api vốn không có quyền DELETE. Nạp vào gốc của worker (WorkerModule).
let AuditJobsModule = class AuditJobsModule {
    job;
    registry;
    pool;
    constructor(job, registry, pool) {
        this.job = job;
        this.registry = registry;
        this.pool = pool;
    }
    // Pool của role dọn audit do module này tạo nên module này đóng (DbModule chỉ đóng pool của nó).
    async onApplicationShutdown() {
        await this.pool?.end();
    }
    onModuleInit() {
        if (this.pool === undefined) {
            (0, logger_1.createLogger)().child({ component: 'audit-cleanup' }).warn(`Thiếu ${audit_cleanup_repository_1.AUDIT_CLEANUP_DATABASE_URL_ENV}: job dọn audit không được đăng ký`);
            return;
        }
        this.registry.register(this.job);
    }
};
exports.AuditJobsModule = AuditJobsModule;
exports.AuditJobsModule = AuditJobsModule = __decorate([
    (0, common_1.Module)({
        imports: [clock_module_1.ClockModule, config_module_1.ConfigModule, jobs_module_1.JobsModule],
        providers: [
            {
                provide: audit_cleanup_repository_1.AUDIT_CLEANUP_POOL,
                useFactory: () => {
                    const url = process.env[audit_cleanup_repository_1.AUDIT_CLEANUP_DATABASE_URL_ENV];
                    return url ? (0, pool_1.createPool)(url) : undefined;
                },
            },
            audit_cleanup_repository_1.AuditCleanupRepository,
            audit_cleanup_job_1.AuditCleanupJob,
        ],
    }),
    __param(2, (0, common_1.Optional)()),
    __param(2, (0, common_1.Inject)(audit_cleanup_repository_1.AUDIT_CLEANUP_POOL)),
    __metadata("design:paramtypes", [audit_cleanup_job_1.AuditCleanupJob,
        job_registry_1.JobRegistry, Function])
], AuditJobsModule);
