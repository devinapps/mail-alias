import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { AlertSenderModule } from './alerts/alerts.module';
import { AuthModule } from './auth/auth.module';
import { CookieSessionReader } from './auth/session-reader';
import { CalendarModule } from './calendar/calendar.module';
import { DriveModule } from './drive/drive.module';
import { ConfigModule } from './common/config/config.module';
import { GuardsModule } from './common/guards/guards.module';
import { SESSION_READER } from './common/guards/session.guard';
import { LimitsController } from './common/limits/limits.controller';
import { DbModule } from './db/db.module';
import { GoogleModule } from './google/google.module';
import { HealthModule } from './health/health.module';
import { MailIndexModule } from './mail-index/mail-index.module';
import { AnnouncementsSendingModule } from './accounts/announcements/announcements.controller';
import { MailModule, mailSigningKeyProviders } from './mail/mail.module';
import { ThreadListRepository } from './mail/thread-list.repository';
import { IndexedThreadListSource, THREAD_LIST_SOURCE } from './mail/thread-list.service';
import { ThreadMetadataService } from './mail/thread-metadata.service';
import { TempFilesModule } from './temp-files/temp-files.module';
import { ImportModule } from './mail-import/import.module';
import { ProvisioningModule } from './provisioning/provisioning.module';
import { ReconciliationModule } from './provisioning/reconciliation.controller';

// PLAN-3/TK-51, DSN-1/CMP-05: module Google dựng từ cấu hình (CONFIG) và bảng hub; một đối tượng dùng chung cho mọi nơi import.
// Toàn cục (PLAN-3/TK-53) để AccountsModule, ProvisioningModule, DelegationHealthModule, đối soát và thông báo nhận client Google qua DI.
const realGoogle: DynamicModule = { ...GoogleModule.registerFromConfig(), global: true };

// Dựng gốc ứng dụng quanh một module Google. Mặc định là bản thật; test cấp Google giả (harness) truyền module thay để bản thật không còn trong đồ thị,
// không dựa vào thứ tự resolve của Nest khi hai module global cấp cùng một token.
// SessionGuard là APP_GUARD (SPEC-1/R-06, DSN-1/RZ-06): GuardsModule giữ danh sách và thứ tự guard toàn cục.
export function createAppModule(google: Type<unknown> | DynamicModule = realGoogle, options: { announcements?: boolean; mailIndex?: boolean; stagedFileCleaner?: boolean } = {}): Type<unknown> {
  class AppRoot {}
  const metadata = {
  // PLAN-5/TK-35, DSN-1/API-91: GET /api/config/limits, chỉ cần phiên (mọi vai trò).
  controllers: [LimitsController],
  imports: [
    ConfigModule,
    AlertSenderModule.fromConfigFile(),
    DbModule,
    HealthModule,
    google,
    // PLAN-3/TK-53: hub, bước cấp phát, đối soát và thông báo admin; AnnouncementsSendingModule thay AnnouncementsModule (có người gửi).
    // PLAN-9/TK-03, DSN-2/CMP-02: lịch alias (toàn cục, cấp AliasCalendarService cho bước cấp phát `calendar`).
    CalendarModule,
    // PLAN-10/TK-04, DSN-3/CMP-02: thư mục gốc Drive của alias (toàn cục, cấp AliasDriveRootService cho bước cấp phát `drive_folder`).
    DriveModule,
    // PLAN-3/TK-59, DSN-1/CMP-08: trở lại hộp thư thật (API-86, API-87); toàn cục, cấp ImportCopyService cho chuyển đổi (DSN-1/RZ-39).
    ImportModule.register(google, { importRoute: false }),
    ProvisioningModule,
    ReconciliationModule,
    ...(options.announcements === false ? [] : [AnnouncementsSendingModule.register({ imports: [google as DynamicModule] })]),
    // DSN-1/CMP-06, API-60: GET /api/mail/threads đọc chỉ mục qua PG_POOL toàn cục của DbModule. PLAN-3/TK-51: ThreadMetadataService và GmailMailClient
    // (từ module Google) làm dòng danh sách có tiêu đề, snippet, người gửi và mở được chi tiết hội thoại.
    MailModule.register({
      imports: [google],
      providers: [ThreadListRepository, IndexedThreadListSource, { provide: THREAD_LIST_SOURCE, useExisting: IndexedThreadListSource }, ThreadMetadataService, ...mailSigningKeyProviders()],
    }),
    // PLAN-4/TK-61, DSN-1/CMP-12: tải tệp lên, bản soạn (mail.temp_dir, limits.unsent_upload_per_alias_bytes) và STAGED_FILE_CLEANER cho xóa alias.
    TempFilesModule.registerFromConfig({ cleaner: options.stagedFileCleaner !== false }),
    // DSN-1/CMP-07, API-81: route POST /internal/gmail/push (Gmail push) và job mail-sync; topic của users.watch lấy từ gmail_push.topic.
    ...(options.mailIndex === false ? [] : [MailIndexModule.register(google, { topicFromConfig: true })]),
    GuardsModule.register({ imports: [AuthModule], providers: [{ provide: SESSION_READER, useExisting: CookieSessionReader }] }),
  ],
};
  Module(metadata)(AppRoot);
  return AppRoot;
}

export const AppModule = createAppModule();
