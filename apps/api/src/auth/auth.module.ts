import { Module, type OnModuleInit } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { AuditModule } from '../audit/audit.module';
import { CONFIG, ConfigModule } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { DbModule } from '../db/db.module';
import { JobRegistry } from '../jobs/job-registry';
import { JobsModule } from '../jobs/jobs.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CookieSessionReader } from './session-reader';
import { SessionCleanupJob } from './session-cleanup.job';
import { SessionRepository } from './session.repository';
import { SESSION_CLOCK, SESSION_TTL_SECONDS, SessionService } from './session.service';

// Phiên đăng nhập (DSN-1/CMP-02): mở, đọc, dọn. Đăng nhập và đăng xuất (TK-05, TK-08) thêm vào module này.
@Module({
  imports: [ConfigModule, DbModule, JobsModule, AccountsModule, AuditModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionRepository,
    SessionService,
    CookieSessionReader,
    SessionCleanupJob,
    { provide: SESSION_CLOCK, useValue: { now: () => new Date() } },
    { provide: SESSION_TTL_SECONDS, inject: [CONFIG], useFactory: (config: AppConfig) => config.session.ttl },
  ],
  exports: [SessionService, SessionRepository, CookieSessionReader],
})
export class AuthModule implements OnModuleInit {
  // JobRegistry là của JobsModule: phải import nó thì Nest mới tiêm được. Ở tiến trình api registry không bao giờ start nên
  // đăng ký vô hại; scheduler chỉ start ở worker.
  constructor(
    private readonly cleanup: SessionCleanupJob,
    private readonly registry: JobRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.cleanup);
  }
}
