import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

export type IncidentKind = 'hub' | 'account';

export interface IncidentKey {
  kind: IncidentKind;
  subject: string;
  // Bước kiểm hoặc scope (cột check_name).
  check: string;
}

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

  // DSN-1/RZ-87: đóng sự cố chưa resolved và trả mốc bắt đầu nếu có đóng. Khóa dòng như lượt nhắc, nên sau khi đóng lượt nhắc không còn thấy sự cố
  // (sự cố hết đúng mốc nhắc chỉ nhận thư hết).
  async resolveOpen(key: IncidentKey, at: Date): Promise<Date | null> {
    const { rows } = await this.pool.query<{ started_at: Date }>(
      'UPDATE alert_incident SET resolved_at = $4 WHERE subject_kind = $1 AND subject = $2 AND check_name = $3 AND resolved_at IS NULL RETURNING started_at',
      [key.kind, key.subject, key.check, at],
    );
    return rows[0]?.started_at ?? null;
  }

  // DSN-1/RZ-87: một UPDATE nguyên tử nhận các sự cố tới mốc started_at + (reminders_sent + 1) giờ và đặt reminders_sent = floor((now − started_at) / 1 giờ)
  // (tối đa một thư mỗi sự cố mỗi lượt, không dồn thư sau khi worker dừng lâu). Bỏ qua khóa `excluded` (sự cố alias không hub của SPEC-1/R-08 có nhịp riêng
  // neo vào last_notified_at).
  async claimDueReminders(at: Date, excluded: { kind: IncidentKind; check: string }): Promise<(IncidentKey & { startedAt: Date })[]> {
    const { rows } = await this.pool.query<{ subject_kind: IncidentKind; subject: string; check_name: string; started_at: Date }>(
      `UPDATE alert_incident
          SET reminders_sent = floor(extract(epoch FROM ($1::timestamptz - started_at)) / 3600)::int, last_notified_at = $1
        WHERE resolved_at IS NULL AND $1::timestamptz >= started_at + (reminders_sent + 1) * interval '1 hour'
          AND NOT (subject_kind = $2 AND check_name = $3)
        RETURNING subject_kind, subject, check_name, started_at`,
      [at, excluded.kind, excluded.check],
    );
    return rows.map((row) => ({ kind: row.subject_kind, subject: row.subject, check: row.check_name, startedAt: row.started_at }));
  }

  async hubAddress(hubId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId]);
    return rows[0]?.address ?? null;
  }
}
