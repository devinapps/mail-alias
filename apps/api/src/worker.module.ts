import { Module } from '@nestjs/common';
import { AuditJobsModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { GoogleModule } from './google/google.module';
import { JobsModule } from './jobs/jobs.module';
import { MailIndexModule } from './mail-index/mail-index.module';

// DSN-1/CMP-13: gốc của tiến trình worker. JobsModule giữ JobRegistry và JobScheduler; mỗi module job đăng ký job của mình vào registry khi khởi tạo,
// nên phải được nạp ở đây: AuthModule (session-cleanup, login-throttle-cleanup), AuditJobsModule (audit-cleanup) và MailIndexModule (mail-sync, PLAN-3/TK-51:
// Google dựng từ cấu hình, topic từ gmail_push.topic). PLAN của SPEC-4 thêm module job của chúng vào đây.
@Module({ imports: [JobsModule, AuthModule, AuditJobsModule, MailIndexModule.register(GoogleModule.registerFromConfig(), { topicFromConfig: true })] })
export class WorkerModule {}
