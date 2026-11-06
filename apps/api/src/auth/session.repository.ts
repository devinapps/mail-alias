import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { type HubUsability, hubUsability } from '../accounts/hub-usability';
import type { Session } from '../common/guards/session.guard';
import { PG_POOL } from '../db/db.module';
import type { Tx } from '../db/transaction';

export interface LiveSession extends Session {
  address: string;
  hubId: string | null;
  hub: HubUsability;
}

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

  // SPEC-1/R-05: còn hạn khi now < expires_at (tuổi đúng TTL là hết hạn). Vai trò đọc từ account.role ở mỗi lần (SPEC-1/R-16); hub dùng được hay không
  // tính từ account.hub_id và hub.state, hub.unreachable_since ở mỗi lần (DSN-1/RZ-08, API-18).
  async findLive(tokenHash: Buffer, now: Date): Promise<LiveSession | null> {
    const { rows } = await this.pool.query<{ account_id: string; created_at: Date; role: Session['role']; address: string; must_change: boolean; hub_id: string | null; hub_state: string | null; unreachable_since: Date | null }>(
      `SELECT s.account_id, s.created_at, a.role, a.address, a.must_change_password AS must_change, a.hub_id, h.state AS hub_state, h.unreachable_since
         FROM session s JOIN account a ON a.id = s.account_id LEFT JOIN hub h ON h.id = a.hub_id
        WHERE s.token_hash = $1 AND $2 < s.expires_at`,
      [tokenHash, now],
    );
    const row = rows[0];
    if (!row) return null;
    const hub = row.hub_state === null ? null : { state: row.hub_state, unreachableSince: row.unreachable_since };
    return {
      accountId: row.account_id,
      createdAt: row.created_at,
      role: row.role,
      address: row.address,
      mustChangePassword: row.must_change,
      hubId: row.hub_id,
      hub: hubUsability({ role: row.role, hubId: row.hub_id }, hub),
    };
  }

  // SPEC-1/R-10: kết thúc mọi phiên của một tài khoản, trong giao dịch đổi thuộc tính của nó.
  async revokeAll(accountId: string, tx: Tx): Promise<void> {
    await tx.query('DELETE FROM session WHERE account_id = $1', [accountId]);
  }

  // SPEC-1/R-10: retire hub kết thúc phiên của mọi alias đang ở hub đó.
  async revokeAllForHub(hubId: string, tx: Tx): Promise<void> {
    await tx.query('DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE hub_id = $1)', [hubId]);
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
