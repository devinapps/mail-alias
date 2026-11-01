import { Inject, Injectable, Optional } from '@nestjs/common';
import { PasswordHasher } from '../auth/password-hasher';
import { AppError } from '../common/errors/error-codes';
import { GOOGLE_FLOW } from '../google/google-flow';
import { DirectoryConflictChecker } from '../provisioning/directory-conflict.checker';
import { AccountRepository } from './account.repository';
import type { ValidatedAccountInput } from './create-account.validator';

// Địa chỉ đã có dòng account trong app (kể cả khi directory Google trống): do người làm đặt vì SPEC-2/R-03 chỉ nêu xung đột ở directory.
export const ACCOUNT_ADDRESS_EXISTS = 'ACCOUNT_ADDRESS_EXISTS';
const NOT_IMPLEMENTED_CODE = 'NOT_IMPLEMENTED';
const UNIQUE_VIOLATION = '23505';

// DSN-1/API-32: 201 {account_id, state: enabled, hub: null}.
export interface CreateAdminResult {
  account_id: string;
  state: 'enabled';
  hub: null;
}

// SPEC-2/X-02: tạo login admin. Đầu vào đã qua CreateAccountValidator (R-02). Admin không có hộp thư nên Google chỉ bị ĐỌC (kiểm directory, R-03):
// không group, không send-as, không slot_reservation (R-11: tải hub không đổi), và enabled ngay (S-02) thay vì qua setup incomplete.
@Injectable()
export class AdminLoginService {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    // Bộ kiểm directory cần DirectoryClient của GoogleModule; chưa nối vào ứng dụng thì không có. Thiếu thì từ chối (501), không bao giờ bỏ qua R-03.
    @Optional() @Inject(DirectoryConflictChecker) private readonly directory?: DirectoryConflictChecker,
  ) {}

  async create(input: ValidatedAccountInput): Promise<CreateAdminResult> {
    if (this.directory === undefined) throw new AppError(NOT_IMPLEMENTED_CODE, 501);
    // SPEC-2/R-03: kiểm directory TRƯỚC khi ghi, không truyền `resend` (đó là ngoại lệ riêng của lần gửi lại alias). Có chủ thì 409, chưa ghi gì.
    await this.directory.assertAddressFree(GOOGLE_FLOW.hub, { address: input.address });
    const passwordHash = await this.hasher.hash(input.password);
    try {
      const account = await this.accounts.insert({
        address: input.address,
        displayName: input.displayName,
        role: 'admin',
        state: 'enabled',
        passwordHash,
        hubId: null,
      });
      return { account_id: account.id, state: 'enabled', hub: null };
    } catch (error) {
      if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === UNIQUE_VIOLATION) throw new AppError(ACCOUNT_ADDRESS_EXISTS, 409);
      throw error;
    }
  }
}
