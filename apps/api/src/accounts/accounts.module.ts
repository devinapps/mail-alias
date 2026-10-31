import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PasswordHasher } from '../auth/password-hasher';
import { SessionRepository } from '../auth/session.repository';
import { DbModule } from '../db/db.module';
import { AccountStateService } from './account-state.service';
import { AccountRepository } from './account.repository';
import { AccountsController } from './accounts.controller';
import { AccountListRepository } from './accounts.repository';

// Kho tài khoản (DSN-1/CMP-15) và băm mật khẩu (DSN-1/RZ-03) cho các module đăng nhập và quản trị tài khoản; danh sách tài khoản của admin (DSN-1/API-30).
@Module({
  imports: [DbModule, AuditModule],
  controllers: [AccountsController],
  providers: [AccountRepository, AccountListRepository, AccountStateService, SessionRepository, PasswordHasher],
  exports: [AccountRepository, PasswordHasher],
})
export class AccountsModule {}
