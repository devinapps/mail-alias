import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

export interface LiveSession {
  accountId: string;
  role: 'admin' | 'alias';
}

// DSN-1/DM-08..DM-10: bảng session chỉ giữ SHA-256 của token. Mốc thời gian do người gọi truyền (đồng hồ tiêm được), không phải now() của DB.
@Injectable()
export class SessionRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async insert(tokenHash: Buffer, accountId: string, createdAt: Date, expiresAt: Date): Promise<void> {
    await this.pool.query('INSERT INTO session (token_hash, account_id, created_at, expires_at) VALUES ($1, $2, $3, $4)', [
      tokenHash,
      accountId,
      createdAt,
      expiresAt,
    ]);
  }

  // SPEC-1/R-05: còn hạn khi now < expires_at (tuổi đúng TTL là hết hạn). Vai trò đọc từ account.role ở mỗi lần (SPEC-1/R-16).
  async findLive(tokenHash: Buffer, now: Date): Promise<LiveSession | null> {
    const { rows } = await this.pool.query<{ account_id: string; role: LiveSession['role'] }>(
      `SELECT s.account_id, a.role
         FROM session s JOIN account a ON a.id = s.account_id
        WHERE s.token_hash = $1 AND $2 < s.expires_at`,
      [tokenHash, now],
    );
    return rows[0] ? { accountId: rows[0].account_id, role: rows[0].role } : null;
  }

  // Trả số phiên đã xóa.
  async deleteExpired(now: Date): Promise<number> {
    const result = await this.pool.query('DELETE FROM session WHERE expires_at <= $1', [now]);
    return result.rowCount ?? 0;
  }
}
