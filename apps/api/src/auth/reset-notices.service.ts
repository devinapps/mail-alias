import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import type { AppConfig } from '../common/config/config.schema';
import { CONFIG } from '../common/config/config.module';
import { PG_POOL } from '../db/db.module';
import { SESSION_CLOCK, type SessionClock } from './session.service';

export interface ResetNotice {
  adminAddress: string;
  // ISO 8601 (UTC) của lần đặt lại.
  at: string;
  // Câu tiếng Việt hiện cho người dùng, giờ theo múi giờ công ty (SPEC-1/R-15).
  text: string;
}

// SPEC-1/R-15: thông báo liệt kê mọi lần admin đặt lại mật khẩu trong 30 ngày gần nhất, ở mọi lần đăng nhập, không tắt được.
// Tính bằng giờ (720) để cửa sổ không lệch theo múi giờ của phiên PostgreSQL (make_interval(days) đổi ngày theo múi giờ có DST).
const WINDOW_HOURS = 30 * 24;

@Injectable()
export class ResetNoticesService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(SESSION_CLOCK) private readonly clock: SessionClock,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  // Lần cách đúng 30 ngày không còn hiện (at > now - 30 ngày). Không có hàm đóng hay xóa thông báo: chỉ đọc.
  async forAccount(accountId: string): Promise<ResetNotice[]> {
    const { rows } = await this.pool.query<{ admin_address: string; at: Date }>(
      `SELECT admin_address, at FROM password_reset_notice
        WHERE account_id = $1 AND at > $2::timestamptz - make_interval(hours => $3::int)
        ORDER BY at, id`,
      [accountId, this.clock.now(), WINDOW_HOURS],
    );
    return rows.map((row) => ({ adminAddress: row.admin_address, at: row.at.toISOString(), text: this.sentence(row.admin_address, row.at) }));
  }

  // "<admin> đặt lại mật khẩu lúc HH:mm ngày DD/MM/YYYY" theo company.timezone.
  private sentence(admin: string, at: Date): string {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: this.config.company.timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(at);
    const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? '';
    return `${admin} đặt lại mật khẩu lúc ${part('hour')}:${part('minute')} ngày ${part('day')}/${part('month')}/${part('year')}`;
  }
}
