import { Module } from '@nestjs/common';
import { PasswordHasher } from '../auth/password-hasher';
import { DbModule } from '../db/db.module';
import { AccountRepository } from './account.repository';

// Kho tài khoản (DSN-1/CMP-15) và băm mật khẩu (DSN-1/RZ-03) cho các module đăng nhập và quản trị tài khoản.
@Module({
  imports: [DbModule],
  providers: [AccountRepository, PasswordHasher],
  exports: [AccountRepository, PasswordHasher],
})
export class AccountsModule {}
