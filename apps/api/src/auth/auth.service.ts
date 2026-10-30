import { isIP } from 'node:net';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository, normalizeAddress } from '../accounts/account.repository';
import { loadHubUsability } from '../accounts/hub-usability';
import { AuditService } from '../audit/audit.service';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { genericLoginFailure, tooManyAttempts } from './auth.messages';
import { LoginThrottleService } from './login-throttle.service';
import { PasswordHasher } from './password-hasher';
import { SessionService } from './session.service';

// Tên loại sự kiện và kết quả audit của đăng nhập (SPEC-1/R-19): do người làm đặt, audit.service.ts cho phép mọi chuỗi.
// `login`: success, failure, hoặc locked_out (lần thử bị 429 vì đang khóa); `login_locked`: chính lần thất bại tạo khóa.
export const LOGIN_AUDIT = {
  action: 'login',
  lockAction: 'login_locked',
  success: 'success',
  failure: 'failure',
  lockedOut: 'locked_out',
  locked: 'locked',
} as const;

// audit.service.ts giới hạn actor và target 512 ký tự; địa chỉ nhập tùy ý không được làm hỏng bản ghi (và biến thất bại thành 500).
// Cùng giới hạn cho khóa đếm theo địa chỉ: địa chỉ dài hơn chỉ đếm theo 512 ký tự đầu (không địa chỉ thật nào dài vậy).
const MAX_ADDRESS_KEY = 512;
const EMPTY_ADDRESS = '(rỗng)';
// PostgreSQL không nhận ký tự NUL trong text: địa chỉ chứa nó không thể là tài khoản nào và không ghi được vào audit.
const INVALID_ADDRESS = '(không hợp lệ)';
// security_history.source_ip và login_failure.source_key NOT NULL: ClientIpResolver (TK-07) luôn trả IP hợp lệ; trước đó request không có
// địa chỉ nguồn thì ghi 0.0.0.0.
const UNKNOWN_SOURCE = '0.0.0.0';

export interface LoginResult {
  role: 'alias' | 'admin';
  displayName: string;
  mustChangePassword: boolean;
  // Thông báo đặt lại 30 ngày gần nhất: TK-13 (ResetNoticesService) điền; tới đó luôn rỗng.
  resetNotices: never[];
  cookie: string;
}

// IPv4 viết dạng IPv6 (::ffff:1.2.3.4) về IPv4; bỏ zone id; không phải IP hợp lệ thì null.
function cleanIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const ip = raw.split('%')[0]!.replace(/^::ffff:/i, '');
  return isIP(ip) === 0 ? null : ip;
}

type Outcome =
  | { kind: 'locked'; lockedMinutes: number }
  | { kind: 'failed'; lockedNow: boolean }
  | { kind: 'opened'; cookie: string };

@Injectable()
export class AuthService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly throttle: LoginThrottleService,
  ) {}

  // DSN-1/RZ-01: thứ tự kiểm của bảng quyết định SPEC-1/R-01: khóa → rỗng → tồn tại → mật khẩu → enabled → hub dùng được → mở phiên.
  // Mọi nhánh thất bại cùng một lỗi (SPEC-1/R-02) và mỗi nhánh gọi đúng một lần verify (DSN-1/RZ-02): băm thật, hoặc băm giả khi không có
  // tài khoản. Verify chỉ chạy Argon2id khi băm đúng định dạng: băm bcrypt cũ tốn theo cost cũ, băm hỏng trả false ngay (Notes TK-02, TK-05).
  async login(input: { address?: string; password?: string }, sourceIp: string | null): Promise<LoginResult> {
    const address = normalizeAddress(input.address ?? '');
    const password = input.password ?? '';
    const source = cleanIp(sourceIp);
    // SPEC-1/R-12: `lockKey` là địa chỉ tra cứu được (khóa tạm chặn mọi lần thử tới nó, kể cả mật khẩu rỗng); `countKey` còn đòi mật khẩu không
    // rỗng, vì địa chỉ hoặc mật khẩu rỗng chỉ được đếm theo nguồn (TK-07), không theo tài khoản.
    const lookupable = address !== '' && !address.includes('\0');
    const lockKey = lookupable ? address.slice(0, MAX_ADDRESS_KEY) : null;
    const countKey = lockKey !== null && password !== '' ? lockKey : null;
    const shown = address === '' ? EMPTY_ADDRESS : address.includes('\0') ? INVALID_ADDRESS : address.slice(0, MAX_ADDRESS_KEY);

    const credentials = lookupable && password !== '' ? await this.accounts.findCredentialsByAddress(address) : null;
    // SPEC-1/R-03: verify chạy ngoài giao dịch (tốn thời gian, không giữ khóa); địa chỉ không tồn tại cũng verify trên băm giả. Khóa tạm được đọc
    // sau đó trong giao dịch (DSN-1/RZ-12), nên request đang bị khóa vẫn tốn thời gian như mọi request.
    const verified = credentials ? await this.hasher.verify(credentials.passwordHash, password) : await this.hasher.verifyUnknownAccount(password);

    // Tài khoản đang khóa thì bỏ qua mọi việc tốn thêm của đường mật khẩu đúng (truy vấn hub, băm lại): request đúng mật khẩu và request sai
    // tốn như nhau, nên 429 không để lộ mật khẩu đúng qua thời gian. Giao dịch bên dưới vẫn đọc lại khóa dưới khóa tư vấn để quyết định cuối.
    const alreadyLocked = await this.throttle.isLocked(lockKey);
    // Đủ điều kiện mở phiên nếu không bị khóa: mật khẩu đúng, enabled, và (với alias) có hub dùng được. Tới TK-09, alias không có hub dùng được
    // chỉ bị từ chối chung như sai mật khẩu, không phiên (TK-09 thêm thông báo và cảnh báo riêng của SPEC-1/R-08).
    const account = !alreadyLocked && credentials && verified && credentials.account.state === 'enabled' && (await loadHubUsability(this.pool, credentials.account)) === 'usable'
      ? credentials.account
      : null;
    // DSN-1/RZ-20: băm không đạt tham số hiện tại được băm lại ở lần đúng này, tính trước khi giữ khóa.
    const rehashed = account && this.hasher.needsRehash(credentials!.passwordHash) ? await this.hasher.hash(password) : null;

    const outcome = await withTransaction<Outcome>(this.pool, async (tx) => {
      const turn = await this.throttle.enter(tx, lockKey);
      if (turn.lockedMinutes !== null) {
        // Lần thử bị 429: không đếm, không gia hạn khóa, một bản ghi audit.
        await this.audit.append({ actor: shown, target: shown, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.lockedOut }, tx);
        return { kind: 'locked', lockedMinutes: turn.lockedMinutes };
      }

      // SPEC-1/R-21, DSN-1/RZ-21: chỉ mở phiên khi mật khẩu vừa xác minh vẫn là mật khẩu hiện tại lúc giữ khóa dòng, và tài khoản còn
      // enabled. Nếu không thì lần này là thất bại như sai mật khẩu.
      const locked = account ? await this.accounts.lockForLogin(tx, account.id) : null;
      if (!account || !locked || locked.passwordVersion !== account.passwordVersion || locked.state !== 'enabled') {
        const lockedNow = await this.throttle.recordFailure(tx, countKey, source ?? UNKNOWN_SOURCE, turn.now);
        await this.audit.append({ actor: shown, target: shown, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.failure }, tx);
        // SPEC-1/R-19: lần thất bại tạo khóa ghi thêm một bản ghi khóa (hai bản ghi), vẫn trả thất bại chung.
        if (lockedNow) await this.audit.append({ actor: shown, target: shown, sourceIp: source, action: LOGIN_AUDIT.lockAction, result: LOGIN_AUDIT.locked }, tx);
        return { kind: 'failed', lockedNow };
      }

      await this.throttle.recordSuccess(tx, countKey!, turn.now);
      if (rehashed !== null) await this.accounts.rehash(tx, account.id, rehashed);
      const session = await this.sessions.create(account.id, tx);
      // SPEC-1/R-19: đúng một bản ghi audit cho lần đăng nhập, cùng giao dịch với phiên; SPEC-1/R-15: một dòng lịch sử bảo mật.
      await this.audit.append({ actor: account.address, target: account.address, sourceIp: source, action: LOGIN_AUDIT.action, result: LOGIN_AUDIT.success }, tx);
      await tx.query("INSERT INTO security_history (account_id, kind, actor, source_ip) VALUES ($1, 'login', $2, $3)", [
        account.id,
        account.address,
        source ?? UNKNOWN_SOURCE,
      ]);
      return { kind: 'opened', cookie: session.cookie };
    });

    // Lỗi chỉ ném sau khi giao dịch đã commit: ném trong giao dịch sẽ rollback dòng thất bại và audit.
    if (outcome.kind === 'locked') throw tooManyAttempts(outcome.lockedMinutes);
    if (outcome.kind === 'failed') {
      if (outcome.lockedNow) this.throttle.logLocked();
      throw genericLoginFailure();
    }
    return {
      role: account!.role,
      displayName: account!.displayName,
      mustChangePassword: account!.mustChangePassword,
      resetNotices: [],
      cookie: outcome.cookie,
    };
  }
}
