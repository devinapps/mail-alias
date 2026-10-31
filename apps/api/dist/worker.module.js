"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkerModule = void 0;
const common_1 = require("@nestjs/common");
const audit_module_1 = require("./audit/audit.module");
const auth_module_1 = require("./auth/auth.module");
const jobs_module_1 = require("./jobs/jobs.module");
// DSN-1/CMP-13: gốc của tiến trình worker. JobsModule giữ JobRegistry và JobScheduler; mỗi module job đăng ký job của mình vào registry khi khởi tạo,
// nên phải được nạp ở đây: AuthModule (session-cleanup, login-throttle-cleanup) và AuditJobsModule (audit-cleanup). PLAN của mail và SPEC-4 thêm module job của chúng vào đây.
let WorkerModule = class WorkerModule {
};
exports.WorkerModule = WorkerModule;
exports.WorkerModule = WorkerModule = __decorate([
    (0, common_1.Module)({ imports: [jobs_module_1.JobsModule, auth_module_1.AuthModule, audit_module_1.AuditJobsModule] })
], WorkerModule);
