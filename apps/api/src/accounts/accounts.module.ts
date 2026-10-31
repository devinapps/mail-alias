import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PasswordHasher } from '../auth/password-hasher';
import { validatePasswordPolicy } from '../auth/password-policy';
import { SessionRepository } from '../auth/session.repository';
import { DbModule } from '../db/db.module';
import { AccountStateService } from './account-state.service';
import { AccountRepository } from './account.repository';
import { AccountsController } from './accounts.controller';
import { AccountListRepository } from './accounts.repository';
import { AliasesController } from './aliases.controller';
import { CreateAccountValidator } from './create-account.validator';
import { PASSWORD_POLICY_PORT } from './ports';

// Kho tài khoản (DSN-1/CMP-15) và băm mật khẩu (DSN-1/RZ-03) cho các module đăng nhập và quản trị tài khoản, cùng danh sách tài khoản của admin (DSN-1/API-30).
// Kiểm đầu vào tạo tài khoản (DSN-1/RZ-23, DSN-1/API-31) dùng cổng chính sách mật khẩu là bản thật của PLAN-2. AuditModule cấp AuditService cho @AuditAction (DSN-1/RZ-44).
@Module({
  imports: [DbModule, AuditModule],
  controllers: [AccountsController, AliasesController],
  providers: [
    AccountRepository,
    AccountListRepository,
    AccountStateService,
    SessionRepository,
    PasswordHasher,
    CreateAccountValidator,
    { provide: PASSWORD_POLICY_PORT, useValue: { validate: validatePasswordPolicy } },
  ],
  exports: [AccountRepository, PasswordHasher],
})
export class AccountsModule {}
