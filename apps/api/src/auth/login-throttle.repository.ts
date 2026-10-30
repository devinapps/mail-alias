import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { advisoryXactLock, type Tx } from '../db/transaction';

export type ThrottleScope = 'account' | 'source';

export interface ThrottleLock {
  lockedAt: Date;
  lockedUntil: Date;
}

// DSN-1/DM-11: ba bảng không có khóa ngoại, khóa là chuỗi địa chỉ đã chuẩn hóa (kể cả địa chỉ không tồn tại) hay khóa nguồn (IPv4 hoặc
// /64 của IPv6). Mọi mốc thời gian do người gọi truyền (đồng hồ của app đọc sau khi giữ khóa), không dùng now() của DB: thứ tự mốc bằng
// thứ tự lấy khóa (DSN-1/RZ-12).
@Injectable()
export class LoginThrottleRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // Khóa tư vấn theo giao dịch: tuần tự hóa mọi lượt của cùng một khóa, có tác dụng cả khi chưa có dòng login_lock.
  async lock(tx: Tx, scope: ThrottleScope, key: string): Promise<void> {
    await advisoryXactLock(tx, `login:${scope}:${key}`);
  }

  async findLock(tx: Tx, scope: ThrottleScope, key: string): Promise<ThrottleLock | null> {
    const { rows } = await tx.query<{ locked_at: Date; locked_until: Date }>('SELECT locked_at, locked_until FROM login_lock WHERE scope = $1 AND key = $2', [
      scope,
      key,
    ]);
    return rows[0] ? { lockedAt: rows[0].locked_at, lockedUntil: rows[0].locked_until } : null;
  }

  // Kiểm nhanh ngoài giao dịch (không khóa): để request tới khóa đang bị khóa không tốn thêm việc nào so với request khác; quyết định cuối
  // vẫn do enter() đọc lại dưới khóa tư vấn.
  async isLocked(scope: ThrottleScope, key: string, now: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query('SELECT 1 FROM login_lock WHERE scope = $1 AND key = $2 AND locked_until > $3', [scope, key, now]);
    return rowCount === 1;
  }

  // `accountKey` null: địa chỉ hoặc mật khẩu rỗng, chỉ được đếm theo nguồn.
  // SPEC-1/R-12, DSN-1/RZ-14: gỡ khóa theo tài khoản (admin đặt mật khẩu tạm). Chỉ xóa dòng login_lock: không đụng login_failure và login_account_reset.
  async deleteAccountLock(tx: Tx, accountKey: string): Promise<void> {
    await tx.query("DELETE FROM login_lock WHERE scope = 'account' AND key = $1", [accountKey]);
  }

  async insertFailure(tx: Tx, accountKey: string | null, sourceKey: string, at: Date): Promise<void> {
    await tx.query('INSERT INTO login_failure (account_key, source_key, at) VALUES ($1, $2, $3)', [accountKey, sourceKey, at]);
  }

  // Đếm lần thất bại của tài khoản sau lần đặt lại gần nhất và trong cửa sổ trượt tính ngược từ `at`; lần cách đúng một cửa sổ bị loại (at > ...).
  async countAccountFailures(tx: Tx, accountKey: string, at: Date, windowSeconds: number): Promise<number> {
    const { rows } = await tx.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM login_failure
        WHERE account_key = $1
          AND at > greatest(
            $2::timestamptz - make_interval(secs => $3::double precision),
            COALESCE((SELECT reset_at FROM login_account_reset WHERE account_key = $1), '-infinity'::timestamptz)
          )`,
      [accountKey, at, windowSeconds],
    );
    return rows[0]!.n;
  }

  // Bộ đếm theo nguồn đếm mọi dòng của source_key trong cửa sổ, không đọc login_account_reset: đăng nhập thành công không làm nó giảm.
  async countSourceFailures(tx: Tx, sourceKey: string, at: Date, windowSeconds: number): Promise<number> {
    const { rows } = await tx.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM login_failure WHERE source_key = $1 AND at > $2::timestamptz - make_interval(secs => $3::double precision)',
      [sourceKey, at, windowSeconds],
    );
    return rows[0]!.n;
  }

  async upsertLock(tx: Tx, scope: ThrottleScope, key: string, lockedAt: Date, lockedUntil: Date): Promise<void> {
    await tx.query(
      `INSERT INTO login_lock (scope, key, locked_at, locked_until) VALUES ($1, $2, $3, $4)
       ON CONFLICT (scope, key) DO UPDATE SET locked_at = EXCLUDED.locked_at, locked_until = EXCLUDED.locked_until`,
      [scope, key, lockedAt, lockedUntil],
    );
  }

  // Đăng nhập thành công chỉ ghi mốc đặt lại; không xóa hay sửa dòng login_failure nào để bộ đếm theo nguồn không giảm.
  async upsertReset(tx: Tx, accountKey: string, resetAt: Date): Promise<void> {
    await tx.query(
      `INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, $2)
       ON CONFLICT (account_key) DO UPDATE SET reset_at = EXCLUDED.reset_at`,
      [accountKey, resetAt],
    );
  }
}
