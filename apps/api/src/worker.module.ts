import { Module } from '@nestjs/common';
import { AuditJobsModule } from './audit/audit.module';
import { AlertSenderModule } from './alerts/alerts.module';
import { AuthModule } from './auth/auth.module';
import { CalendarModule } from './calendar/calendar.module';
import { DriveModule } from './drive/drive.module';
import { GoogleModule } from './google/google.module';
import { DailyJobsModule } from './jobs/daily-jobs.module';
import { JobsModule } from './jobs/jobs.module';
import { MailIndexModule } from './mail-index/mail-index.module';
import { MailJobsModule } from './mail/mail-jobs.module';

// DSN-1/CMP-13: gốc của tiến trình worker. JobsModule giữ JobRegistry và JobScheduler; mỗi module job đăng ký job của mình vào registry khi khởi tạo,
// nên phải được nạp ở đây: AuthModule (session-cleanup, login-throttle-cleanup), AuditJobsModule (audit-cleanup) và MailIndexModule (mail-sync, PLAN-3/TK-51:
// Google dựng từ cấu hình, topic từ gmail_push.topic). PLAN của SPEC-4 thêm module job của chúng vào đây.
// PLAN-3/TK-53: DailyJobsModule đăng ký slot-reservation-sweep, reconciliation, delegation-health. PLAN-4/TK-61: MailJobsModule đăng ký mail-purge. Module Google dựng một lần và toàn cục để mọi module
// (đối soát, health check, hub) nhận client Google qua DI.
// PLAN-9/TK-24: CalendarModule cấp AliasCalendarService để cấp phát từ worker gọi Google cho bước `calendar` thay vì hoãn.
// PLAN-10/TK-04: DriveModule cấp AliasDriveRootService cho bước `drive_folder` như vậy.
const google = { ...GoogleModule.registerFromConfig(), global: true };

@Module({ imports: [AlertSenderModule.fromConfigFile(), JobsModule, AuthModule, AuditJobsModule, google, CalendarModule, DriveModule, MailIndexModule.register(google, { topicFromConfig: true }), DailyJobsModule, MailJobsModule] })
export class WorkerModule {}
