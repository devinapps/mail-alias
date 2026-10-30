import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AuditService } from '../audit/audit.service';
import { passwordPolicyViolated } from '../auth/auth.messages';
import { normalizeIp } from '../auth/client-ip';
import { LoginThrottleService } from '../auth/login-throttle.service';
import { PasswordHasher } from '../auth/password-hasher';
import { validatePasswordPolicy } from '../auth/password-policy';
import { SESSION_CLOCK, type SessionClock, SessionService } from '../auth/session.service';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { withTransaction } from '../db/transaction';
import { AccountRepository } from './account.repository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNKNOWN_SOURCE = '0.0.0.0';
// Tên loại sự kiện audit của việc admin đặt lại mật khẩu (SPEC-1/R-19): do người làm đặt.
export const RESET_AUDIT = { action: 'password_reset', success: 'success' } as const;

const notFound = (): AppError => new AppError(ErrorCode.NOT_FOUND, 404);

@Injectable()
export class TemporaryPasswordService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    private readonly accounts: AccountRepository,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly throttle: LoginThrottleService,
    private readonly audit: AuditService,
  ) {}

  // SPEC-1/R-14, DSN-1/RZ-14, API-08: thứ tự lỗi: chính mình (403), chính sách (400), không tồn tại (404). Không kiểm state của đích.
  async set(actorId: string, targetId: string, temporaryPassword: string, sourceIp: string | null): Promise<void> {
    if (targetId === actorId) throw new AppError(ErrorCode.FORBIDDEN, 403);
    const violations = validatePasswordPolicy(temporaryPassword);
    if (violations.length > 0) throw passwordPolicyViolated(violations);
    const [actor, target] = UUID.test(targetId) ? await Promise.all([this.accounts.findById(actorId), this.accounts.findById(targetId)]) : [null, null];
    if (actor === null || target === null) throw notFound();
    const hash = await this.hasher.hash(temporaryPassword);
    const source = normalizeIp(sourceIp) ?? UNKNOWN_SOURCE;
    const key = target.address.slice(0, 512);

    await withTransaction(this.pool, async (tx) => {
      // Thứ tự khóa của DSN-1/RZ-12: khóa tư vấn tài khoản (qua clearAccountLock) rồi mới FOR UPDATE dòng account; hai admin đồng thời được
      // tuần tự hóa ở đây, lần ghi sau thắng và cả hai dòng thông báo còn.
      await this.throttle.clearAccountLock(tx, key);
      const { rowCount } = await tx.query('SELECT 1 FROM account WHERE id = $1 FOR UPDATE', [target.id]);
      if (rowCount !== 1) throw notFound();
      const at = this.clock.now();
      await this.accounts.setPassword(target.id, hash, true, tx);
      await this.sessions.revokeAll(target.id, tx);
      await tx.query('INSERT INTO password_reset_notice (account_id, admin_id, admin_address, at) VALUES ($1, $2, $3, $4)', [target.id, actor.id, actor.address, at]);
      await tx.query("INSERT INTO security_history (account_id, kind, actor, at, source_ip) VALUES ($1, 'password_reset', $2, $3, $4)", [target.id, actor.address, at, source]);
      await this.audit.append(
        { actor: actor.address, target: target.address, sourceIp: source === UNKNOWN_SOURCE ? null : source, action: RESET_AUDIT.action, result: RESET_AUDIT.success },
        tx,
      );
    });
  }
}
