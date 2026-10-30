import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';
import type { Tx } from '../db/transaction';
import { LoginThrottleRepository } from './login-throttle.repository';
import { SESSION_CLOCK, type SessionClock } from './session.service';

// SPEC-1/R-12, DSN-1/DM-11: bốn tham số cấu hình được (login.*); ở đây giữ phần của khóa theo tài khoản. Là đối tượng thường để test đổi thời gian khóa.
export const LOGIN_THROTTLE_OPTIONS = Symbol('LOGIN_THROTTLE_OPTIONS');
export const LOGIN_THROTTLE_LOGGER = Symbol('LOGIN_THROTTLE_LOGGER');

export interface LoginThrottleOptions {
  accountThreshold: number;
  windowSeconds: number;
  lockSeconds: number;
}

export interface LoginTurn {
  // `$t` của cả lượt: đọc ngay sau khi giữ khóa, dùng cho mọi mốc của lượt (DSN-1/RZ-12).
  now: Date;
  // Có giá trị khi tài khoản đang bị khóa: số phút của khóa đã đặt, dùng cho thông báo 429.
  lockedMinutes: number | null;
}

// Mọi hàm chạy trong giao dịch của lượt đăng nhập (AuthService): ném lỗi ở đó sẽ rollback cả dòng thất bại lẫn audit, nên kết quả
// được trả về và lỗi 429 hay thất bại chung chỉ ném sau khi commit.
@Injectable()
export class LoginThrottleService {
  constructor(
    private readonly repository: LoginThrottleRepository,
    @Inject(LOGIN_THROTTLE_OPTIONS) private readonly options: LoginThrottleOptions,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    @Inject(LOGIN_THROTTLE_LOGGER) private readonly logger: Logger,
  ) {}

  // Tài khoản đang bị khóa lúc này? Kiểm ngoài giao dịch, trước mọi việc tốn kém của request (hub, băm lại), để 429 không có oracle thời gian.
  async isLocked(accountKey: string | null): Promise<boolean> {
    return accountKey !== null && (await this.repository.isAccountLocked(accountKey, this.clock.now()));
  }

  // Giữ khóa tư vấn của tài khoản rồi đọc lại login_lock: hai request cùng chờ khóa không đếm thêm và không gia hạn khóa vừa đặt.
  // `accountKey` là địa chỉ tra cứu được, kể cả khi mật khẩu rỗng (bảng R-01: khóa đứng đầu, mọi lần thử bị 429); null khi địa chỉ rỗng hay
  // không hợp lệ: không có trạng thái theo tài khoản.
  async enter(tx: Tx, accountKey: string | null): Promise<LoginTurn> {
    if (accountKey !== null) await this.repository.lockAccount(tx, accountKey);
    const now = this.clock.now();
    const lock = accountKey === null ? null : await this.repository.findAccountLock(tx, accountKey);
    // `$t < locked_until`: lúc locked_until đúng thì đã mở.
    if (lock !== null && now < lock.lockedUntil) {
      return { now, lockedMinutes: Math.ceil((lock.lockedUntil.getTime() - lock.lockedAt.getTime()) / 60_000) };
    }
    return { now, lockedMinutes: null };
  }

  // Ghi một lần thất bại (sai mật khẩu, hoặc đúng mật khẩu nhưng bị từ chối) và khóa khi đủ ngưỡng. `accountKey` null (mật khẩu rỗng, địa chỉ
  // rỗng): chỉ được đếm theo nguồn (TK-07), không theo tài khoản. Trả true khi chính lần này tạo khóa: lần đó vẫn nhận thất bại chung, từ
  // lần sau mới là 429.
  async recordFailure(tx: Tx, accountKey: string | null, sourceKey: string, now: Date): Promise<boolean> {
    if (accountKey === null) return false;
    await this.repository.insertFailure(tx, accountKey, sourceKey, now);
    const failures = await this.repository.countAccountFailures(tx, accountKey, now, this.options.windowSeconds);
    if (failures < this.options.accountThreshold) return false;

    await this.repository.upsertAccountLock(tx, accountKey, now, new Date(now.getTime() + this.options.lockSeconds * 1000));
    return true;
  }

  // Một dòng log mỗi lần khóa, ghi SAU khi giao dịch commit (rollback thì không có khóa nào để ghi), không mang địa chỉ (địa chỉ không tồn
  // tại có thể là chuỗi người dùng gõ nhầm).
  logLocked(): void {
    this.logger.warn({ scope: 'account', lockSeconds: this.options.lockSeconds }, 'Tài khoản đăng nhập bị khóa tạm');
  }

  // SPEC-1/R-12: đăng nhập thành công đặt lại bộ đếm của tài khoản.
  async recordSuccess(tx: Tx, accountKey: string, now: Date): Promise<void> {
    await this.repository.upsertReset(tx, accountKey, now);
  }
}
