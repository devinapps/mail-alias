import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

export type IncidentKind = 'hub' | 'account';

// DSN-1/DM-46: một dòng cho mỗi sự cố, khóa (subject_kind, subject, check_name), tối đa một sự cố chưa resolved mỗi khóa (chỉ mục duy nhất từng phần).
@Injectable()
export class AlertIncidentRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // Mở sự cố nếu chưa có sự cố chưa resolved cùng khóa; true cho đúng một người gọi khi nhiều lời gọi chạy song song (người đó gửi thư bắt đầu).
  async open(kind: IncidentKind, subject: string, check: string, at: Date): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `INSERT INTO alert_incident (subject_kind, subject, check_name, started_at, last_notified_at) VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (subject_kind, subject, check_name) WHERE resolved_at IS NULL DO NOTHING`,
      [kind, subject, check, at],
    );
    return rowCount === 1;
  }

  // Nhận quyền gửi thư nhắc: chỉ khi lần gửi trước (last_notified_at, kể cả lần gửi lỗi) cách đây ít nhất `seconds`; một UPDATE nguyên tử nên song song vẫn một người nhận.
  async claimRenotify(kind: IncidentKind, subject: string, check: string, at: Date, seconds: number): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      `UPDATE alert_incident SET last_notified_at = $4
        WHERE subject_kind = $1 AND subject = $2 AND check_name = $3 AND resolved_at IS NULL
          AND ($4::timestamptz - last_notified_at) >= make_interval(secs => $5::double precision)`,
      [kind, subject, check, at, seconds],
    );
    return rowCount === 1;
  }

  // Đóng sự cố chưa resolved của khóa (nếu có); lần mở sau là sự cố mới và gửi thư bắt đầu mới.
  async resolve(kind: IncidentKind, subject: string, check: string, at: Date): Promise<void> {
    await this.pool.query(
      'UPDATE alert_incident SET resolved_at = $4 WHERE subject_kind = $1 AND subject = $2 AND check_name = $3 AND resolved_at IS NULL',
      [kind, subject, check, at],
    );
  }

  async hubAddress(hubId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId]);
    return rows[0]?.address ?? null;
  }
}
