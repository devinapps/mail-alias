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
exports.MailJobsModule = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
const job_registry_1 = require("../jobs/job-registry");
const jobs_module_1 = require("../jobs/jobs.module");
const temp_file_cleanup_job_1 = require("../temp-files/temp-file-cleanup.job");
const purge_job_1 = require("./purge.job");
// DSN-1/CMP-13, PLAN-4/TK-61, TK-42: đăng ký job mail-purge (PurgeJob, PLAN-4/TK-29) và temp-file-cleanup (PLAN-4/TK-42) vào JobRegistry của worker khi khởi tạo, theo mẫu DailyJobsModule.
let MailJobsModule = class MailJobsModule {
    registry;
    purge;
    tempCleanup;
    constructor(registry, purge, tempCleanup) {
        this.registry = registry;
        this.purge = purge;
        this.tempCleanup = tempCleanup;
    }
    onModuleInit() {
        this.registry.register(this.purge);
        this.registry.register(this.tempCleanup);
    }
};
exports.MailJobsModule = MailJobsModule;
exports.MailJobsModule = MailJobsModule = __decorate([
    (0, common_1.Module)({
        imports: [db_module_1.DbModule, jobs_module_1.JobsModule],
        providers: [
            { provide: purge_job_1.PurgeJob, inject: [db_module_1.PG_POOL], useFactory: (pool) => new purge_job_1.PurgeJob(pool) },
            { provide: temp_file_cleanup_job_1.TempFileCleanupJob, inject: [db_module_1.PG_POOL], useFactory: (pool) => new temp_file_cleanup_job_1.TempFileCleanupJob(pool) },
        ],
    }),
    __param(0, (0, common_1.Inject)(job_registry_1.JobRegistry)),
    __param(1, (0, common_1.Inject)(purge_job_1.PurgeJob)),
    __param(2, (0, common_1.Inject)(temp_file_cleanup_job_1.TempFileCleanupJob)),
    __metadata("design:paramtypes", [job_registry_1.JobRegistry,
        purge_job_1.PurgeJob,
        temp_file_cleanup_job_1.TempFileCleanupJob])
], MailJobsModule);
