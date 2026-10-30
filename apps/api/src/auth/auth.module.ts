import { Module, type OnModuleInit, Optional } from '@nestjs/common';
import { CONFIG, ConfigModule } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { DbModule } from '../db/db.module';
import { JobRegistry } from '../jobs/job-registry';
import { CookieSessionReader } from './session-reader';
import { SessionCleanupJob } from './session-cleanup.job';
import { SessionRepository } from './session.repository';
import { SESSION_CLOCK, SESSION_TTL_SECONDS, SessionService } from './session.service';

// Phiên đăng nhập (DSN-1/CMP-02): mở, đọc, dọn. Đăng nhập và đăng xuất (TK-05, TK-08) thêm vào module này.
@Module({
  imports: [ConfigModule, DbModule],
  providers: [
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
  // JobRegistry chỉ có trong tiến trình worker (JobsModule); ở tiến trình api thì không có gì để đăng ký.
  constructor(
    private readonly cleanup: SessionCleanupJob,
    @Optional() private readonly registry?: JobRegistry,
  ) {}

  onModuleInit(): void {
    this.registry?.register(this.cleanup);
  }
}
