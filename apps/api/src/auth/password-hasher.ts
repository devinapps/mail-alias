import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import * as argon2 from 'argon2';
import * as bcrypt from 'bcryptjs';

// Tham số Argon2id do kỹ sư chọn (DSN-1/RZ-03 chỉ chốt thuật toán, gói `argon2` và salt trong chuỗi PHC): bằng mặc định
// của gói `argon2` 0.45, ghi tường minh để nâng gói không âm thầm đổi tham số (needsRehash so với các giá trị này).
export const ARGON2ID_PARAMS = { memoryCost: 65_536, timeCost: 3, parallelism: 4 } as const;

const ARGON2ID_PREFIX = '$argon2id$';
// Băm bcrypt của app cũ (bcryptjs, lambda/auth.js:1): `$2a$`, `$2b$` hoặc `$2y$`.
const BCRYPT_PREFIX = /^\$2[aby]\$/;

@Injectable()
export class PasswordHasher {
  // DSN-1/RZ-02: băm giả sinh lúc khởi động, cùng tham số, cho đường địa chỉ không tồn tại. Mật khẩu ngẫu nhiên bị bỏ đi.
  private readonly dummyHash = this.hash(randomBytes(32).toString('base64url'));

  // SPEC-1/R-03: Argon2id, salt ngẫu nhiên do gói sinh và nằm trong chuỗi PHC.
  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id, ...ARGON2ID_PARAMS });
  }

  // true chỉ khi mật khẩu khớp rõ ràng (SPEC-1/R-03); chuỗi băm không theo định dạng đã biết, hay đúng tiền tố mà hỏng
  // (argon2 và bcryptjs ném lỗi), thì false: đăng nhập vẫn nhận thất bại chung thay vì 500 (SPEC-1/R-02).
  async verify(hash: string, password: string): Promise<boolean> {
    try {
      if (hash.startsWith(ARGON2ID_PREFIX)) return await argon2.verify(hash, password);
      // SPEC-1/R-20: băm bcrypt chuyển nguyên từ app cũ vẫn đăng nhập được.
      if (BCRYPT_PREFIX.test(hash)) return await bcrypt.compare(password, hash);
    } catch {
      return false;
    }
    return false;
  }

  // DSN-1/RZ-20: mọi băm không phải Argon2id theo tham số hiện tại phải băm lại sau lần verify đúng.
  needsRehash(hash: string): boolean {
    return !hash.startsWith(ARGON2ID_PREFIX) || argon2.needsRehash(hash, ARGON2ID_PARAMS);
  }

  // DSN-1/RZ-02: chạy argon2.verify trên băm giả để địa chỉ không tồn tại tốn cùng thời gian; luôn false.
  async verifyUnknownAccount(password: string): Promise<false> {
    await argon2.verify(await this.dummyHash, password);
    return false;
  }
}
