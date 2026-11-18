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
var MailIndexModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.MailIndexModule = void 0;
const common_1 = require("@nestjs/common");
const pubsub_oidc_guard_1 = require("../auth/pubsub-oidc.guard");
const config_module_1 = require("../common/config/config.module");
const job_registry_1 = require("../jobs/job-registry");
const jobs_module_1 = require("../jobs/jobs.module");
const gmail_push_controller_1 = require("./gmail-push.controller");
const history_processor_1 = require("./history-processor");
const mail_index_repository_1 = require("./mail-index.repository");
const mail_sync_job_1 = require("./mail-sync.job");
const push_auth_1 = require("./push-auth");
const state_writer_1 = require("./state-writer");
const sync_service_1 = require("./sync.service");
const watch_service_1 = require("./watch.service");
// DSN-1/CMP-07. Pool lấy từ DbModule (toàn cục, DSN-1/CMP-15). GmailMailClient và GoogleAuthService đến từ module Google của ứng dụng
// (GoogleModule.register cần cấu hình môi trường nên module này nhận nó làm tham số).
// Có tham số `sync` thì module còn mang route Gmail push, đồng bộ bù, users.watch và job `mail-sync` (cần ConfigModule và JobsModule).
// Không có thì chỉ có bộ lập chỉ mục từ history (PLAN-4/TK-06, TK-07).
let MailIndexModule = MailIndexModule_1 = class MailIndexModule {
    registry;
    job;
    // JobRegistry và job chỉ có khi module dựng với `sync`. Ở tiến trình api registry không bao giờ start nên đăng ký vô hại.
    constructor(registry, job) {
        this.registry = registry;
        this.job = job;
    }
    static register(google, sync) {
        const base = [mail_index_repository_1.MailIndexRepository, state_writer_1.StateWriter, history_processor_1.HistoryProcessor];
        if (sync === undefined) {
            return { module: MailIndexModule_1, imports: [google], providers: base, exports: [history_processor_1.HistoryProcessor, mail_index_repository_1.MailIndexRepository, state_writer_1.StateWriter] };
        }
        return {
            module: MailIndexModule_1,
            imports: [google, config_module_1.ConfigModule, jobs_module_1.JobsModule],
            controllers: [gmail_push_controller_1.GmailPushController],
            providers: [
                ...base,
                sync_service_1.SyncService,
                watch_service_1.WatchService,
                mail_sync_job_1.MailSyncJob,
                pubsub_oidc_guard_1.PubsubOidcGuard,
                ...push_auth_1.pushAuthProviders,
                { provide: watch_service_1.GMAIL_WATCH_API, useClass: watch_service_1.HttpGmailWatchApi },
                sync.topicFromConfig === true
                    ? { provide: watch_service_1.GMAIL_WATCH_OPTIONS, inject: [config_module_1.CONFIG], useFactory: (config) => ({ topicName: config.gmail_push.topic }) }
                    : { provide: watch_service_1.GMAIL_WATCH_OPTIONS, useValue: { ...(sync.topicName === undefined ? {} : { topicName: sync.topicName }) } },
                { provide: watch_service_1.MAIL_INDEX_CLOCK, useValue: { now: () => new Date() } },
            ],
            exports: [history_processor_1.HistoryProcessor, mail_index_repository_1.MailIndexRepository, state_writer_1.StateWriter, sync_service_1.SyncService],
        };
    }
    onModuleInit() {
        if (this.registry !== undefined && this.job !== undefined)
            this.registry.register(this.job);
    }
};
exports.MailIndexModule = MailIndexModule;
exports.MailIndexModule = MailIndexModule = MailIndexModule_1 = __decorate([
    (0, common_1.Module)({}),
    __param(0, (0, common_1.Optional)()),
    __param(1, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [job_registry_1.JobRegistry,
        mail_sync_job_1.MailSyncJob])
], MailIndexModule);
