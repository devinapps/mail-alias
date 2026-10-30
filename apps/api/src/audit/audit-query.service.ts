import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import type { AppConfig } from '../common/config/config.schema';
import { PG_POOL } from '../db/db.module';

export interface AuditEntryView {
  actor: string;
  target: string;
  // ISO 8601 (UTC).
  at: string;
  sourceIp: string | null;
  action: string;
  result: string;
}

export interface AuditFilter {
  // Địa chỉ đã chuẩn hóa: khớp actor hoặc target.
  account?: string;
  // Ngày dạng YYYY-MM-DD theo company.timezone, cả hai đầu gồm trong khoảng.
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

// DSN-1/API-11, SPEC-1/R-19: chỉ đọc; role DB của api chỉ có SELECT và INSERT trên audit_entry (migration 0004).
@Injectable()
export class AuditQueryService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  async list({ account, from, to, limit, offset }: AuditFilter): Promise<AuditEntryView[]> {
    // Ngày theo múi giờ công ty: [00:00 của from, 00:00 của ngày sau to) tính trong múi giờ đó rồi đổi sang thời điểm tuyệt đối (đúng cả ngày có DST).
    const { rows } = await this.pool.query<{ actor: string; target: string; at: Date; ip: string | null; action: string; result: string }>(
      `SELECT actor, target, at, host(source_ip) AS ip, action, result FROM audit_entry
        WHERE ($1::text IS NULL OR actor = $1 OR target = $1)
          AND ($2::date IS NULL OR at >= ($2::date)::timestamp AT TIME ZONE $4)
          AND ($3::date IS NULL OR at < (($3::date + 1))::timestamp AT TIME ZONE $4)
        ORDER BY at DESC, id DESC LIMIT $5 OFFSET $6`,
      [account ?? null, from ?? null, to ?? null, this.config.company.timezone, limit, offset],
    );
    return rows.map((row) => ({ actor: row.actor, target: row.target, at: row.at.toISOString(), sourceIp: row.ip, action: row.action, result: row.result }));
  }
}
