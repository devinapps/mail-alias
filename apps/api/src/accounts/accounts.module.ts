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
import { AdminLoginService } from './admin-login.service';
import { AdminsController } from './admins.controller';
import { AliasesController } from './aliases.controller';
import { CreateAccountValidator } from './create-account.validator';
import { PASSWORD_POLICY_PORT } from './ports';

// Kho tài khoản (DSN-1/CMP-15) và băm mật khẩu (DSN-1/RZ-03) cho các module đăng nhập và quản trị tài khoản, cùng danh sách tài khoản của admin (DSN-1/API-30).
// Tạo login admin (DSN-1/API-32) cần DirectoryConflictChecker (PLAN-3/TK-11): module nào có DirectoryClient thì cấp, chưa có thì route trả 501 (AdminLoginService).
// Kiểm đầu vào tạo tài khoản (DSN-1/RZ-23, DSN-1/API-31) dùng cổng chính sách mật khẩu là bản thật của PLAN-2. AuditModule cấp AuditService cho @AuditAction (DSN-1/RZ-44).
@Module({
  imports: [DbModule, AuditModule],
  controllers: [AccountsController, AliasesController, AdminsController],
  providers: [
    AccountRepository,
    AccountListRepository,
    AccountStateService,
    AdminLoginService,
    SessionRepository,
    PasswordHasher,
    CreateAccountValidator,
    { provide: PASSWORD_POLICY_PORT, useValue: { validate: validatePasswordPolicy } },
  ],
  exports: [AccountRepository, PasswordHasher],
})
export class AccountsModule {}
