import type { Pool } from 'pg';
import type { Tx } from '../db/transaction';

// DSN-1/API-48: kết quả job hàng loạt (bảng admin_job, admin_job_item của migration 0044).
export type JobKind = 'move';
export type ItemResult = 'pending' | 'done' | 'error';

export interface JobItem {
  account_id: string;
  result: ItemResult;
  error: string | null;
  downtime_ms: number | null;
  uncopied: string[];
}

export interface JobView {
  kind: JobKind | 'convert';
  status: 'running' | 'done';
  items: JobItem[];
  // DSN-1/API-48, SPEC-2/R-18: chỉ job kind convert.
  calendar_files_not_copied?: boolean;
}

export interface ItemOutcome {
  result: Exclude<ItemResult, 'pending'>;
  error?: string;
  downtimeMs?: number;
  uncopied?: string[];
}

type Db = Pick<Tx, 'query'>;

export class AdminJobRepository {
  constructor(private readonly pool: Pool) {}

  async create(kind: JobKind, targetHubId: string, accountIds: string[]): Promise<string> {
    const { rows } = await this.pool.query<{ id: string }>('INSERT INTO admin_job (kind, target_hub_id) VALUES ($1, $2) RETURNING id', [kind, targetHubId]);
    const jobId = rows[0]!.id;
    await this.pool.query(
      'INSERT INTO admin_job_item (job_id, position, account_id) SELECT $1, ord - 1, id FROM unnest($2::uuid[]) WITH ORDINALITY AS t(id, ord)',
      [jobId, accountIds],
    );
    return jobId;
  }

  // `db`: người gọi truyền giao dịch khi ghi kết quả cùng giao dịch nhả chỗ giữ (DSN-1/RZ-40).
  async setItem(db: Db, jobId: string, accountId: string, outcome: ItemOutcome): Promise<void> {
    await db.query('UPDATE admin_job_item SET result = $3, error = $4, downtime_ms = $5, uncopied = $6 WHERE job_id = $1 AND account_id = $2', [
      jobId,
      accountId,
      outcome.result,
      outcome.error ?? null,
      outcome.downtimeMs ?? null,
      outcome.uncopied ?? [],
    ]);
  }

  async finish(jobId: string): Promise<void> {
    await this.pool.query("UPDATE admin_job SET status = 'done', finished_at = now() WHERE id = $1", [jobId]);
  }

  async find(jobId: string): Promise<JobView | undefined> {
    const job = (await this.pool.query<{ kind: JobKind | 'convert'; status: 'running' | 'done' }>('SELECT kind, status FROM admin_job WHERE id = $1', [jobId])).rows[0];
    if (job === undefined) return undefined;
    const { rows } = await this.pool.query<JobItem>('SELECT account_id, result, error, downtime_ms, uncopied FROM admin_job_item WHERE job_id = $1 ORDER BY position', [jobId]);
    if (job.kind !== 'convert') return { kind: job.kind, status: job.status, items: rows };
    // DSN-1/API-48: dòng conversion mà job trỏ tới qua conversion.job_id hay, với job chạy lại, qua admin_job_item.account_id (SPEC-2/R-18).
    const conversion = await this.pool.query<{ calendar_files_not_copied: boolean }>(
      `SELECT c.calendar_files_not_copied FROM conversion c
       WHERE c.job_id = $1 OR c.account_id = (SELECT i.account_id FROM admin_job_item i WHERE i.job_id = $1 LIMIT 1)
       ORDER BY c.job_id = $1 DESC LIMIT 1`,
      [jobId],
    );
    return { kind: job.kind, status: job.status, items: rows, calendar_files_not_copied: conversion.rows[0]?.calendar_files_not_copied ?? false };
  }
}
