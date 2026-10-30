import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AccountRepository } from '../accounts/account.repository';
import { AuditService } from '../audit/audit.service';
import { unauthorized } from '../common/guards/session.guard';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { currentPasswordIncorrect, passwordPolicyViolated, passwordUnchanged, tooManyAttempts } from './auth.messages';
import { LOGIN_AUDIT } from './auth.service';
import { normalizeIp, sourceKeyOf, UNKNOWN_SOURCE_KEY } from './client-ip';
import { LoginThrottleService } from './login-throttle.service';
import { PasswordHasher } from './password-hasher';
import { validatePasswordPolicy } from './password-policy';
import { SessionService } from './session.service';
import type { ThrottleScope } from './login-throttle.repository';

// Tên loại sự kiện audit của việc tự đổi mật khẩu (SPEC-1/R-19): do người làm đặt; kết quả dùng chung từ vựng với đăng nhập.
export const PASSWORD_AUDIT = { action: 'password_change' } as const;

type Outcome =
  | { kind: 'locked'; lockedMinutes: number }
  | { kind: 'wrong'; locksCreated: ThrottleScope[] }
  | { kind: 'policy'; violations: string[] }
  | { kind: 'unchanged' }
  | { kind: 'changed' };

@Injectable()
export class PasswordService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
    private readonly throttle: LoginThrottleService,
  ) {}

  // SPEC-1/R-11, R-04, R-10, R-12, R-21; DSN-1/API-04, RZ-11. Verify mật khẩu hiện tại chạy ngoài giao dịch (như đăng nhập); giao dịch lấy khóa tư vấn
  // tài khoản rồi nguồn TRƯỚC khi khóa dòng account (DSN-1/RZ-12), đọc lại khóa tạm, rồi quyết định. Lỗi chỉ ném sau commit.
  async change(accountId: string, input: { currentPassword: string; newPassword: string }, sourceIp: string | null): Promise<void> {
    const { currentPassword, newPassword } = input;
    const source = normalizeIp(sourceIp);
    const sourceKey = source === null ? UNKNOWN_SOURCE_KEY : sourceKeyOf(source);
    const credentials = await this.accounts.findCredentialsById(accountId);
    if (credentials === null) throw unauthorized();
    const { account } = credentials;
    const key = account.address.slice(0, 512);

    const alreadyLocked = await this.throttle.isLocked(key, sourceKey);
    const correct = await this.hasher.verify(credentials.passwordHash, currentPassword);
    const violations = correct ? validatePasswordPolicy(newPassword) : [];
    const unchanged = correct && newPassword === currentPassword;
    // Băm mật khẩu mới trước khi giữ khóa (tốn thời gian), chỉ khi sẽ dùng tới.
    const newHash = correct && !alreadyLocked && violations.length === 0 && !unchanged ? await this.hasher.hash(newPassword) : null;

    const outcome = await withTransaction<Outcome>(this.pool, async (tx) => {
      const turn = await this.throttle.enter(tx, key, sourceKey);
      const entry = (result: string, action: string = PASSWORD_AUDIT.action) => ({ actor: account.address, target: account.address, sourceIp: source, action, result });
      if (turn.lockedMinutes !== null) {
        // Đang khóa: 429, không đếm, không gia hạn, không kết thúc phiên.
        await this.audit.append(entry(LOGIN_AUDIT.lockedOut), tx);
        return { kind: 'locked', lockedMinutes: turn.lockedMinutes };
      }
      // SPEC-1/R-21: mật khẩu vừa xác minh phải còn là mật khẩu hiện tại lúc giữ khóa dòng, nếu không thì coi như sai.
      const locked = correct ? await this.accounts.lockForLogin(tx, account.id) : null;
      const current = correct && locked !== null && locked.passwordVersion === account.passwordVersion;
      if (!current) {
        const locksCreated = await this.throttle.recordFailure(tx, key, sourceKey, turn.now);
        await this.audit.append(entry(LOGIN_AUDIT.failure), tx);
        for (const scope of locksCreated) {
          await this.audit.append({ ...entry(LOGIN_AUDIT.locked, LOGIN_AUDIT.lockAction), target: scope === 'account' ? account.address : sourceKey }, tx);
        }
        return { kind: 'wrong', locksCreated };
      }
      if (violations.length > 0) return { kind: 'policy', violations };
      if (unchanged) return { kind: 'unchanged' };
      // SPEC-1/R-10, R-18: chỉ đổi mật khẩu, rồi kết thúc mọi phiên (kể cả phiên hiện tại) trong cùng giao dịch, một bản ghi audit.
      // Hiếm: khóa hết hạn giữa lần kiểm nhanh và giao dịch nên chưa băm; băm tại chỗ thay vì ghi null.
      await this.accounts.setPassword(account.id, newHash ?? (await this.hasher.hash(newPassword)), false, tx);
      await this.sessions.revokeAll(account.id, tx);
      await this.audit.append(entry(LOGIN_AUDIT.success), tx);
      return { kind: 'changed' };
    });

    if (outcome.kind === 'locked') throw tooManyAttempts(outcome.lockedMinutes);
    if (outcome.kind === 'wrong') {
      for (const scope of outcome.locksCreated) this.throttle.logLocked(scope);
      throw currentPasswordIncorrect();
    }
    if (outcome.kind === 'policy') throw passwordPolicyViolated(outcome.violations);
    if (outcome.kind === 'unchanged') throw passwordUnchanged();
  }
}
