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
const alerts_module_1 = require("./alerts/alerts.module");
const auth_module_1 = require("./auth/auth.module");
const google_module_1 = require("./google/google.module");
const daily_jobs_module_1 = require("./jobs/daily-jobs.module");
const jobs_module_1 = require("./jobs/jobs.module");
const mail_index_module_1 = require("./mail-index/mail-index.module");
const mail_jobs_module_1 = require("./mail/mail-jobs.module");
// DSN-1/CMP-13: gốc của tiến trình worker. JobsModule giữ JobRegistry và JobScheduler; mỗi module job đăng ký job của mình vào registry khi khởi tạo,
// nên phải được nạp ở đây: AuthModule (session-cleanup, login-throttle-cleanup), AuditJobsModule (audit-cleanup) và MailIndexModule (mail-sync, PLAN-3/TK-51:
// Google dựng từ cấu hình, topic từ gmail_push.topic). PLAN của SPEC-4 thêm module job của chúng vào đây.
// PLAN-3/TK-53: DailyJobsModule đăng ký slot-reservation-sweep, reconciliation, delegation-health. PLAN-4/TK-61: MailJobsModule đăng ký mail-purge. Module Google dựng một lần và toàn cục để mọi module
// (đối soát, health check, hub) nhận client Google qua DI.
const google = { ...google_module_1.GoogleModule.registerFromConfig(), global: true };
let WorkerModule = class WorkerModule {
};
exports.WorkerModule = WorkerModule;
exports.WorkerModule = WorkerModule = __decorate([
    (0, common_1.Module)({ imports: [alerts_module_1.AlertSenderModule.fromConfigFile(), jobs_module_1.JobsModule, auth_module_1.AuthModule, audit_module_1.AuditJobsModule, google, mail_index_module_1.MailIndexModule.register(google, { topicFromConfig: true }), daily_jobs_module_1.DailyJobsModule, mail_jobs_module_1.MailJobsModule] })
], WorkerModule);
