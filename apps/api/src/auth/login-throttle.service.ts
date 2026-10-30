import { Inject, Injectable } from '@nestjs/common';
import type { Logger } from 'pino';
import type { Tx } from '../db/transaction';
import { LoginThrottleRepository, type ThrottleLock, type ThrottleScope } from './login-throttle.repository';
import { SESSION_CLOCK, type SessionClock } from './session.service';

// SPEC-1/R-12, DSN-1/DM-11: tham số khóa tạm (login.*). Là đối tượng thường để test đổi thời gian khóa và danh sách IP văn phòng.
export const LOGIN_THROTTLE_OPTIONS = Symbol('LOGIN_THROTTLE_OPTIONS');
export const LOGIN_THROTTLE_LOGGER = Symbol('LOGIN_THROTTLE_LOGGER');

// SPEC-1/R-12: IP văn phòng khai trong cấu hình dùng ngưỡng 100 thay cho ngưỡng nguồn. Spec nêu giá trị này như hằng, không như tham số.
export const OFFICE_SOURCE_THRESHOLD = 100;

export interface LoginThrottleOptions {
  accountThreshold: number;
  sourceThreshold: number;
  windowSeconds: number;
  lockSeconds: number;
  // Khóa nguồn (sourceKeyOf) của các IP văn phòng.
  officeSourceKeys: Set<string>;
}

export interface LoginTurn {
  // `$t` của cả lượt: đọc ngay sau khi giữ hai khóa, dùng cho mọi mốc của lượt (DSN-1/RZ-12).
  now: Date;
  // Có giá trị khi tài khoản hoặc nguồn đang bị khóa: số phút của khóa đã đặt (khóa hết hạn muộn hơn), dùng cho thông báo 429.
  lockedMinutes: number | null;
}

const minutesOf = (lock: ThrottleLock): number => Math.ceil((lock.lockedUntil.getTime() - lock.lockedAt.getTime()) / 60_000);

// Mọi hàm nhận `tx` chạy trong giao dịch của lượt đăng nhập (AuthService): ném lỗi ở đó sẽ rollback cả dòng thất bại lẫn audit, nên kết quả
// được trả về và lỗi 429 hay thất bại chung chỉ ném sau khi commit.
@Injectable()
export class LoginThrottleService {
  constructor(
    private readonly repository: LoginThrottleRepository,
    @Inject(LOGIN_THROTTLE_OPTIONS) private readonly options: LoginThrottleOptions,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    @Inject(LOGIN_THROTTLE_LOGGER) private readonly logger: Logger,
  ) {}

  // Tài khoản hoặc nguồn đang bị khóa lúc này? Kiểm ngoài giao dịch, trước mọi việc tốn kém của request (hub, băm lại), để 429 không có
  // oracle thời gian.
  async isLocked(accountKey: string | null, sourceKey: string): Promise<boolean> {
    const now = this.clock.now();
    if (accountKey !== null && (await this.repository.isLocked('account', accountKey, now))) return true;
    return this.repository.isLocked('source', sourceKey, now);
  }

  // Giữ khóa tư vấn tài khoản rồi khóa tư vấn nguồn, luôn theo thứ tự này (DSN-1/RZ-12, không deadlock), rồi đọc lại login_lock: hai request
  // cùng chờ khóa không đếm thêm và không gia hạn khóa vừa đặt. `accountKey` là địa chỉ tra cứu được, kể cả khi mật khẩu rỗng (bảng R-01:
  // khóa đứng đầu, mọi lần thử bị 429); null khi địa chỉ rỗng hay không hợp lệ.
  async enter(tx: Tx, accountKey: string | null, sourceKey: string): Promise<LoginTurn> {
    if (accountKey !== null) await this.repository.lock(tx, 'account', accountKey);
    await this.repository.lock(tx, 'source', sourceKey);
    const now = this.clock.now();
    const found = [
      accountKey === null ? null : await this.repository.findLock(tx, 'account', accountKey),
      await this.repository.findLock(tx, 'source', sourceKey),
    ];
    // `$t < locked_until`: lúc locked_until đúng thì đã mở.
    const active = found.filter((lock): lock is ThrottleLock => lock !== null && now < lock.lockedUntil);
    if (active.length === 0) return { now, lockedMinutes: null };
    const longest = active.reduce((a, b) => (b.lockedUntil > a.lockedUntil ? b : a));
    return { now, lockedMinutes: minutesOf(longest) };
  }

  // Ghi một lần thất bại (sai mật khẩu, hoặc đúng mật khẩu nhưng bị từ chối) và khóa khi đủ ngưỡng. `accountKey` null (mật khẩu hay địa chỉ
  // rỗng): chỉ đếm theo nguồn. Trả các khóa do chính lần này tạo: lần đó vẫn nhận thất bại chung, từ lần sau mới là 429.
  async recordFailure(tx: Tx, accountKey: string | null, sourceKey: string, now: Date): Promise<ThrottleScope[]> {
    await this.repository.insertFailure(tx, accountKey, sourceKey, now);
    const lockedUntil = new Date(now.getTime() + this.options.lockSeconds * 1000);
    const created: ThrottleScope[] = [];

    if (accountKey !== null && (await this.repository.countAccountFailures(tx, accountKey, now, this.options.windowSeconds)) >= this.options.accountThreshold) {
      await this.repository.upsertLock(tx, 'account', accountKey, now, lockedUntil);
      created.push('account');
    }
    const threshold = this.options.officeSourceKeys.has(sourceKey) ? OFFICE_SOURCE_THRESHOLD : this.options.sourceThreshold;
    if ((await this.repository.countSourceFailures(tx, sourceKey, now, this.options.windowSeconds)) >= threshold) {
      await this.repository.upsertLock(tx, 'source', sourceKey, now, lockedUntil);
      created.push('source');
    }
    return created;
  }

  // DSN-1/RZ-14: gỡ khóa tài khoản dưới khóa tư vấn của nó (lấy trước khi khóa dòng account, đúng thứ tự RZ-12); bộ đếm lần sai giữ nguyên.
  async clearAccountLock(tx: Tx, accountKey: string): Promise<void> {
    await this.repository.lock(tx, 'account', accountKey);
    await this.repository.deleteAccountLock(tx, accountKey);
  }

  // SPEC-1/R-12: đăng nhập thành công đặt lại bộ đếm của tài khoản, không đụng bộ đếm nguồn.
  async recordSuccess(tx: Tx, accountKey: string, now: Date): Promise<void> {
    await this.repository.upsertReset(tx, accountKey, now);
  }

  // Một dòng log mỗi lần khóa, ghi SAU khi giao dịch commit (rollback thì không có khóa nào để ghi), không mang địa chỉ hay IP (địa chỉ không
  // tồn tại có thể là chuỗi người dùng gõ nhầm).
  logLocked(scope: ThrottleScope): void {
    this.logger.warn({ scope, lockSeconds: this.options.lockSeconds }, 'Khóa tạm đăng nhập');
  }
}
