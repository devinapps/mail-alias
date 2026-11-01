import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

// DSN-1/DM-19: một dòng mỗi bước của mỗi account (khóa chính account_id + step), nên chạy lại không bao giờ tạo dòng trùng.
export type StepName = 'group' | 'send_as' | 'calendar' | 'drive_folder' | 'probe_inbound' | 'probe_outbound';
export type StepStatus = 'pending' | 'done' | 'failed';

export interface StepRow {
  step: StepName;
  status: StepStatus;
  first_call_at: Date | null;
  finished_at: Date | null;
  error_text: string | null;
}

@Injectable()
export class ProvisioningStepRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async accountExists(accountId: string): Promise<boolean> {
    const { rows } = await this.pool.query('SELECT 1 FROM account WHERE id = $1', [accountId]);
    return rows.length > 0;
  }

  // Theo thứ tự enum (group, send_as, calendar, drive_folder, probe_*).
  async list(accountId: string): Promise<StepRow[]> {
    const { rows } = await this.pool.query<StepRow>(
      'SELECT step, status, first_call_at, finished_at, error_text FROM provisioning_step WHERE account_id = $1 ORDER BY step',
      [accountId],
    );
    return rows;
  }

  // Bắt đầu (hay chạy lại) một bước chưa done: giữ first_call_at đã lưu (mốc 10 phút của SPEC-2/R-06), chưa có thì đặt `nowMs`.
  // Trả mốc (ms). Bước đã done không bị đổi.
  async begin(accountId: string, step: StepName, nowMs: number): Promise<number> {
    const { rows } = await this.pool.query<{ first_call_at: Date }>(
      `INSERT INTO provisioning_step (account_id, step, status, first_call_at)
       VALUES ($1, $2, 'pending', $3)
       ON CONFLICT (account_id, step) DO UPDATE
         SET status = CASE WHEN provisioning_step.status = 'done' THEN provisioning_step.status ELSE 'pending' END,
             first_call_at = COALESCE(provisioning_step.first_call_at, EXCLUDED.first_call_at)
       RETURNING first_call_at`,
      [accountId, step, new Date(nowMs)],
    );
    return rows[0]!.first_call_at.getTime();
  }

  async finish(accountId: string, step: StepName, outcome: { status: 'done'; note?: string } | { status: 'failed'; error: string }, nowMs: number): Promise<void> {
    await this.pool.query(
      `UPDATE provisioning_step SET status = $3, finished_at = $4, error_text = $5 WHERE account_id = $1 AND step = $2`,
      [accountId, step, outcome.status, new Date(nowMs), outcome.status === 'failed' ? outcome.error : (outcome.note ?? null)],
    );
  }
}
