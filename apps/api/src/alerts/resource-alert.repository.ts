import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';
import { nextStreaks, STREAK_LENGTH, type ResourceMetric } from './resource-alert.state';

export interface ResourceAlertEvent {
  kind: 'opened' | 'resolved';
  startedAt: Date;
}

// DSN-1/DM-46: `resource_alert_state` một dòng mỗi chỉ số; sự cố tài nguyên là dòng `alert_incident` khóa ('environment', môi trường, chỉ số).
@Injectable()
export class ResourceAlertRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // DSN-1/RZ-100: một giao dịch có khóa dòng trên dòng của chỉ số; trả sự kiện mở hay đóng sự cố nếu lần đo này gây ra.
  async record(environment: string, metric: ResourceMetric, at: Date, value: number | null): Promise<ResourceAlertEvent | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Dòng của chỉ số sinh ra ở lần đo đầu tiên; ON CONFLICT để khóa dòng được cả khi hai lượt chạy cùng lúc.
      const inserted = await client.query(
        'INSERT INTO resource_alert_state (metric, last_measured_at) VALUES ($1, $2) ON CONFLICT (metric) DO NOTHING',
        [metric, at],
      );
      const { rows } = await client.query<{ above_streak: number; below_streak: number; last_measured_at: Date }>(
        'SELECT above_streak, below_streak, last_measured_at FROM resource_alert_state WHERE metric = $1 FOR UPDATE',
        [metric],
      );
      const row = rows[0]!;
      const open = await client.query<{ started_at: Date }>(
        `SELECT started_at FROM alert_incident WHERE subject_kind = 'environment' AND subject = $1 AND check_name = $2 AND resolved_at IS NULL`,
        [environment, metric],
      );
      const openStartedAt = open.rows[0]?.started_at ?? null;
      const previous = inserted.rowCount === 1 ? null : { above: row.above_streak, below: row.below_streak, lastMeasuredAt: row.last_measured_at };
      const streaks = nextStreaks(previous, at, value, openStartedAt !== null);
      await client.query('UPDATE resource_alert_state SET above_streak = $2, below_streak = $3, last_measured_at = $4 WHERE metric = $1', [
        metric,
        Math.min(streaks.above, STREAK_LENGTH),
        Math.min(streaks.below, STREAK_LENGTH),
        at,
      ]);
      let event: ResourceAlertEvent | null = null;
      if (openStartedAt === null && streaks.above === STREAK_LENGTH) {
        // SPEC-4/R-24: lần đo thứ 5 liên tiếp trên 70 mở sự cố, started_at là mốc lần đo đó.
        await client.query(
          `INSERT INTO alert_incident (subject_kind, subject, check_name, started_at, last_notified_at) VALUES ('environment', $1, $2, $3, $3)`,
          [environment, metric, at],
        );
        event = { kind: 'opened', startedAt: at };
      } else if (openStartedAt !== null && streaks.below === STREAK_LENGTH) {
        // SPEC-4/R-24: 5 lần đo liên tiếp không trên 70 khi sự cố mở thì đóng sự cố.
        await client.query(
          `UPDATE alert_incident SET resolved_at = $3 WHERE subject_kind = 'environment' AND subject = $1 AND check_name = $2 AND resolved_at IS NULL`,
          [environment, metric, at],
        );
        await client.query('UPDATE resource_alert_state SET below_streak = 0 WHERE metric = $1', [metric]);
        event = { kind: 'resolved', startedAt: openStartedAt };
      }
      await client.query('COMMIT');
      return event;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
