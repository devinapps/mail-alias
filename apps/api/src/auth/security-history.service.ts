import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

export interface SecurityHistoryEntry {
  kind: string;
  actor: string;
  // ISO 8601 (UTC).
  at: string;
  sourceIp: string;
}

// DSN-1/DM-14, SPEC-1/R-15: chỉ đọc. Không có hàm sửa hay xóa; trigger của DB cũng chặn UPDATE, DELETE và TRUNCATE.
@Injectable()
export class SecurityHistoryService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // DSN-1/API-05: chỉ lọc theo account_id của phiên, mới nhất trước.
  async list(accountId: string, limit: number, offset: number): Promise<SecurityHistoryEntry[]> {
    const { rows } = await this.pool.query<{ kind: string; actor: string; at: Date; ip: string }>(
      `SELECT kind, actor, at, host(source_ip) AS ip FROM security_history
        WHERE account_id = $1 ORDER BY at DESC, id DESC LIMIT $2 OFFSET $3`,
      [accountId, limit, offset],
    );
    return rows.map((row) => ({ kind: row.kind, actor: row.actor, at: row.at.toISOString(), sourceIp: row.ip }));
  }
}
