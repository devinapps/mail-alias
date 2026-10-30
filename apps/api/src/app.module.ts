import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CookieSessionReader } from './auth/session-reader';
import { ConfigModule } from './common/config/config.module';
import { GuardsModule } from './common/guards/guards.module';
import { SESSION_READER } from './common/guards/session.guard';
import { DbModule } from './db/db.module';
import { HealthModule } from './health/health.module';

// SessionGuard là APP_GUARD (SPEC-1/R-06, DSN-1/RZ-06): GuardsModule giữ danh sách và thứ tự guard toàn cục.
@Module({
  imports: [
    ConfigModule,
    DbModule,
    HealthModule,
    GuardsModule.register({ imports: [AuthModule], providers: [{ provide: SESSION_READER, useExisting: CookieSessionReader }] }),
  ],
})
export class AppModule {}
