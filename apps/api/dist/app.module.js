"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
exports.createAppModule = createAppModule;
const common_1 = require("@nestjs/common");
const alerts_module_1 = require("./alerts/alerts.module");
const auth_module_1 = require("./auth/auth.module");
const session_reader_1 = require("./auth/session-reader");
const config_module_1 = require("./common/config/config.module");
const guards_module_1 = require("./common/guards/guards.module");
const session_guard_1 = require("./common/guards/session.guard");
const limits_controller_1 = require("./common/limits/limits.controller");
const db_module_1 = require("./db/db.module");
const google_module_1 = require("./google/google.module");
const health_module_1 = require("./health/health.module");
const mail_index_module_1 = require("./mail-index/mail-index.module");
const announcements_controller_1 = require("./accounts/announcements/announcements.controller");
const mail_module_1 = require("./mail/mail.module");
const thread_list_repository_1 = require("./mail/thread-list.repository");
const thread_list_service_1 = require("./mail/thread-list.service");
const thread_metadata_service_1 = require("./mail/thread-metadata.service");
const temp_files_module_1 = require("./temp-files/temp-files.module");
const provisioning_module_1 = require("./provisioning/provisioning.module");
const reconciliation_controller_1 = require("./provisioning/reconciliation.controller");
// PLAN-3/TK-51, DSN-1/CMP-05: module Google dựng từ cấu hình (CONFIG) và bảng hub; một đối tượng dùng chung cho mọi nơi import.
// Toàn cục (PLAN-3/TK-53) để AccountsModule, ProvisioningModule, DelegationHealthModule, đối soát và thông báo nhận client Google qua DI.
const realGoogle = { ...google_module_1.GoogleModule.registerFromConfig(), global: true };
// Dựng gốc ứng dụng quanh một module Google. Mặc định là bản thật; test cấp Google giả (harness) truyền module thay để bản thật không còn trong đồ thị,
// không dựa vào thứ tự resolve của Nest khi hai module global cấp cùng một token.
// SessionGuard là APP_GUARD (SPEC-1/R-06, DSN-1/RZ-06): GuardsModule giữ danh sách và thứ tự guard toàn cục.
function createAppModule(google = realGoogle, options = {}) {
    class AppRoot {
    }
    const metadata = {
        // PLAN-5/TK-35, DSN-1/API-91: GET /api/config/limits, chỉ cần phiên (mọi vai trò).
        controllers: [limits_controller_1.LimitsController],
        imports: [
            config_module_1.ConfigModule,
            alerts_module_1.AlertSenderModule.fromConfigFile(),
            db_module_1.DbModule,
            health_module_1.HealthModule,
            google,
            // PLAN-3/TK-53: hub, bước cấp phát, đối soát và thông báo admin; AnnouncementsSendingModule thay AnnouncementsModule (có người gửi).
            provisioning_module_1.ProvisioningModule,
            reconciliation_controller_1.ReconciliationModule,
            ...(options.announcements === false ? [] : [announcements_controller_1.AnnouncementsSendingModule.register({ imports: [google] })]),
            // DSN-1/CMP-06, API-60: GET /api/mail/threads đọc chỉ mục qua PG_POOL toàn cục của DbModule. PLAN-3/TK-51: ThreadMetadataService và GmailMailClient
            // (từ module Google) làm dòng danh sách có tiêu đề, snippet, người gửi và mở được chi tiết hội thoại.
            mail_module_1.MailModule.register({
                imports: [google],
                providers: [thread_list_repository_1.ThreadListRepository, thread_list_service_1.IndexedThreadListSource, { provide: thread_list_service_1.THREAD_LIST_SOURCE, useExisting: thread_list_service_1.IndexedThreadListSource }, thread_metadata_service_1.ThreadMetadataService, ...(0, mail_module_1.mailSigningKeyProviders)()],
            }),
            // PLAN-4/TK-61, DSN-1/CMP-12: tải tệp lên, bản soạn (mail.temp_dir, limits.unsent_upload_per_alias_bytes) và STAGED_FILE_CLEANER cho xóa alias.
            temp_files_module_1.TempFilesModule.registerFromConfig({ cleaner: options.stagedFileCleaner !== false }),
            // DSN-1/CMP-07, API-81: route POST /internal/gmail/push (Gmail push) và job mail-sync; topic của users.watch lấy từ gmail_push.topic.
            ...(options.mailIndex === false ? [] : [mail_index_module_1.MailIndexModule.register(google, { topicFromConfig: true })]),
            guards_module_1.GuardsModule.register({ imports: [auth_module_1.AuthModule], providers: [{ provide: session_guard_1.SESSION_READER, useExisting: session_reader_1.CookieSessionReader }] }),
        ],
    };
    (0, common_1.Module)(metadata)(AppRoot);
    return AppRoot;
}
exports.AppModule = createAppModule();
