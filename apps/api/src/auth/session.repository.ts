import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import type { Session } from '../common/guards/session.guard';
import { PG_POOL } from '../db/db.module';
import type { Tx } from '../db/transaction';

// DSN-1/DM-08..DM-10: bảng session chỉ giữ SHA-256 của token. Mốc thời gian do người gọi truyền (đồng hồ tiêm được), không phải now() của DB.
@Injectable()
export class SessionRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // Truyền `tx` để phiên được mở trong giao dịch đã khóa dòng tài khoản (DSN-1/RZ-21).
  async insert(tokenHash: Buffer, accountId: string, createdAt: Date, expiresAt: Date, tx?: Tx): Promise<void> {
    const runner: { query(text: string, values?: unknown[]): Promise<unknown> } = tx ?? this.pool;
    await runner.query('INSERT INTO session (token_hash, account_id, created_at, expires_at) VALUES ($1, $2, $3, $4)', [
      tokenHash,
      accountId,
      createdAt,
      expiresAt,
    ]);
  }

  // SPEC-1/R-05: còn hạn khi now < expires_at (tuổi đúng TTL là hết hạn). Vai trò đọc từ account.role ở mỗi lần (SPEC-1/R-16).
  async findLive(tokenHash: Buffer, now: Date): Promise<Session | null> {
    const { rows } = await this.pool.query<{ account_id: string; role: Session['role'] }>(
      `SELECT s.account_id, a.role
         FROM session s JOIN account a ON a.id = s.account_id
        WHERE s.token_hash = $1 AND $2 < s.expires_at`,
      [tokenHash, now],
    );
    return rows[0] ? { accountId: rows[0].account_id, role: rows[0].role } : null;
  }

  // DSN-1/RZ-09: thu hồi đúng phiên của băm này (kể cả đã hết hạn); trả địa chỉ của tài khoản nếu có dòng bị xóa, null nếu không.
  async revoke(tokenHash: Buffer, tx: Tx): Promise<string | null> {
    const { rows } = await tx.query<{ address: string }>(
      `WITH deleted AS (DELETE FROM session WHERE token_hash = $1 RETURNING account_id)
       SELECT a.address FROM deleted d JOIN account a ON a.id = d.account_id`,
      [tokenHash],
    );
    return rows[0]?.address ?? null;
  }

  // Trả số phiên đã xóa.
  async deleteExpired(now: Date): Promise<number> {
    const result = await this.pool.query('DELETE FROM session WHERE expires_at <= $1', [now]);
    return result.rowCount ?? 0;
  }
}
