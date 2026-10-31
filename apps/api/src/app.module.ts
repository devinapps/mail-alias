import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CookieSessionReader } from './auth/session-reader';
import { ConfigModule } from './common/config/config.module';
import { GuardsModule } from './common/guards/guards.module';
import { SESSION_READER } from './common/guards/session.guard';
import { DbModule } from './db/db.module';
import { HealthModule } from './health/health.module';
import { MailModule } from './mail/mail.module';
import { ThreadListRepository } from './mail/thread-list.repository';
import { IndexedThreadListSource, THREAD_LIST_SOURCE } from './mail/thread-list.service';

// SessionGuard là APP_GUARD (SPEC-1/R-06, DSN-1/RZ-06): GuardsModule giữ danh sách và thứ tự guard toàn cục.
@Module({
  imports: [
    ConfigModule,
    DbModule,
    HealthModule,
    // DSN-1/CMP-06, API-60: GET /api/mail/threads đọc chỉ mục qua PG_POOL toàn cục của DbModule.
    MailModule.register({
      providers: [ThreadListRepository, IndexedThreadListSource, { provide: THREAD_LIST_SOURCE, useExisting: IndexedThreadListSource }],
    }),
    GuardsModule.register({ imports: [AuthModule], providers: [{ provide: SESSION_READER, useExisting: CookieSessionReader }] }),
  ],
})
export class AppModule {}
