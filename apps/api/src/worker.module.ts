import { Module } from '@nestjs/common';
import { AuditJobsModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { JobsModule } from './jobs/jobs.module';

// DSN-1/CMP-13: gốc của tiến trình worker. JobsModule giữ JobRegistry và JobScheduler; mỗi module job đăng ký job của mình vào registry khi khởi tạo,
// nên phải được nạp ở đây: AuthModule (session-cleanup, login-throttle-cleanup) và AuditJobsModule (audit-cleanup). PLAN của mail và SPEC-4 thêm module job của chúng vào đây.
@Module({ imports: [JobsModule, AuthModule, AuditJobsModule] })
export class WorkerModule {}
