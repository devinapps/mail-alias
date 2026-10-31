"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.JobsModule = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../common/config/config.module");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const job_registry_1 = require("./job-registry");
const job_run_repository_1 = require("./job-run.repository");
// DSN-1/CMP-13: module của tiến trình worker (apps/api/src/worker.ts), không thuộc AppModule. Module của từng job đăng ký
// job của mình vào JobRegistry khi khởi tạo (onModuleInit), trước khi worker gọi JobScheduler.start().
let JobsModule = class JobsModule {
};
exports.JobsModule = JobsModule;
exports.JobsModule = JobsModule = __decorate([
    (0, common_1.Module)({
        imports: [config_module_1.ConfigModule, db_module_1.DbModule],
        providers: [
            job_registry_1.JobRegistry,
            job_run_repository_1.JobRunRepository,
            {
                provide: job_registry_1.JobScheduler,
                inject: [job_registry_1.JobRegistry, job_run_repository_1.JobRunRepository, config_module_1.CONFIG],
                useFactory: (registry, runs, config) => new job_registry_1.JobScheduler({
                    registry,
                    runs,
                    timezone: config.company.timezone,
                    logger: (0, logger_1.createLogger)().child({ component: 'worker' }),
                }),
            },
        ],
        exports: [job_registry_1.JobRegistry, job_run_repository_1.JobRunRepository, job_registry_1.JobScheduler],
    })
], JobsModule);
