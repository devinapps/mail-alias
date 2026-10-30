import { Module, type OnModuleInit } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { AlertIncidentModule } from '../alerts/alerts.module';
import { AuditAdminModule, AuditModule } from '../audit/audit.module';
import { CONFIG, ConfigModule } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { ClockModule } from '../common/clock.module';
import { createLogger } from '../common/logging/logger';
import { DbModule } from '../db/db.module';
import { JobRegistry } from '../jobs/job-registry';
import { JobsModule } from '../jobs/jobs.module';
import { AdminRoleController } from '../accounts/admin-role.controller';
import { AdminRoleService } from '../accounts/admin-role.service';
import { TemporaryPasswordController } from '../accounts/temporary-password.controller';
import { TemporaryPasswordService } from '../accounts/temporary-password.service';
import { AuthController } from './auth.controller';
import { ResetNoticesService } from './reset-notices.service';
import { SecurityHistoryController } from './security-history.controller';
import { SecurityHistoryService } from './security-history.service';
import { PasswordController } from './password.controller';
import { PasswordService } from './password.service';
import { AuthService } from './auth.service';
import { LoginThrottleRepository } from './login-throttle.repository';
import { LOGIN_THROTTLE_LOGGER, LOGIN_THROTTLE_OPTIONS, type LoginThrottleOptions, LoginThrottleService } from './login-throttle.service';
import { ClientIpResolver, normalizeIp, sourceKeyOf } from './client-ip';
import { LoginThrottleCleanupJob } from './login-throttle-cleanup.job';
import { CookieSessionReader } from './session-reader';
import { SessionCleanupJob } from './session-cleanup.job';
import { SessionRepository } from './session.repository';
import { SESSION_TTL_SECONDS, SessionService } from './session.service';

// Phiên đăng nhập (DSN-1/CMP-02): mở, đọc, dọn. Đăng nhập và đăng xuất (TK-05, TK-08) thêm vào module này.
@Module({
  imports: [ClockModule, ConfigModule, DbModule, JobsModule, AccountsModule, AuditModule, AuditAdminModule, AlertIncidentModule],
  // Controller và service đặt mật khẩu tạm nằm ở accounts/ nhưng cần phiên, khóa tạm và băm của auth: đăng ký ở đây để tránh vòng nhập giữa AccountsModule và AuthModule.
  controllers: [AuthController, PasswordController, SecurityHistoryController, TemporaryPasswordController, AdminRoleController],
  providers: [
    AuthService,
    PasswordService,
    SecurityHistoryService,
    ResetNoticesService,
    TemporaryPasswordService,
    AdminRoleService,
    ClientIpResolver,
    LoginThrottleRepository,
    LoginThrottleService,
    SessionRepository,
    SessionService,
    CookieSessionReader,
    SessionCleanupJob,
    LoginThrottleCleanupJob,
    {
      provide: LOGIN_THROTTLE_OPTIONS,
      inject: [CONFIG],
      useFactory: (config: AppConfig): LoginThrottleOptions => ({
        accountThreshold: config.login.account_threshold,
        sourceThreshold: config.login.source_threshold,
        officeSourceKeys: new Set(config.login.office_ips.map((ip) => sourceKeyOf(normalizeIp(ip)!))),
        windowSeconds: config.login.window,
        lockSeconds: config.login.lock_duration,
      }),
    },
    { provide: LOGIN_THROTTLE_LOGGER, useFactory: () => createLogger().child({ component: 'login-throttle' }) },
    { provide: SESSION_TTL_SECONDS, inject: [CONFIG], useFactory: (config: AppConfig) => config.session.ttl },
  ],
  exports: [SessionService, SessionRepository, CookieSessionReader],
})
export class AuthModule implements OnModuleInit {
  // JobRegistry là của JobsModule: phải import nó thì Nest mới tiêm được. Ở tiến trình api registry không bao giờ start nên
  // đăng ký vô hại; scheduler chỉ start ở worker.
  constructor(
    private readonly cleanup: SessionCleanupJob,
    private readonly throttleCleanup: LoginThrottleCleanupJob,
    private readonly registry: JobRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.cleanup);
    this.registry.register(this.throttleCleanup);
  }
}
