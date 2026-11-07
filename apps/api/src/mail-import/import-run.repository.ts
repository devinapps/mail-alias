import type { Pool } from 'pg';
import { withTransaction } from '../db/transaction';
import type { SourceFolder, TargetView } from './import-view-mapping';

export interface ImportCounts {
  sourceCounts: Record<SourceFolder, number>;
  viewCounts: Record<TargetView, number>;
  skipped: number;
  drafts: number;
}

export interface ImportRunView {
  id: string;
  dry_run: boolean;
  status: string;
  view_counts: Record<TargetView, number>;
  source_counts: Record<SourceFolder, number>;
  skipped: number;
  drafts: number;
  errors: number;
}

export interface ImportedMessage {
  runId: string;
  aliasId: string;
  // Message-ID, hoặc id thư nguồn khi không có (khóa chạy lại không trùng, SPEC-3/R-27).
  key: string;
  gmailMessageId: string;
  read: boolean;
  view: TargetView;
  enteredViewAt: Date;
}

const UUID =/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// DSN-1/DM-33: import_run chỉ giữ số đếm, không tiêu đề, người gửi hay nội dung (SPEC-3/R-26).
export class ImportRunRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: { source: string; targetAliasId: string | null; dryRun: boolean }): Promise<string> {
    const { rows } = await this.pool.query<{ id: string }>(
      "INSERT INTO import_run (kind, source, target_alias_id, dry_run, status) VALUES ('import', $1, $2, $3, 'running') RETURNING id",
      [input.source, input.targetAliasId, input.dryRun],
    );
    return rows[0]!.id;
  }

  async finish(runId: string, counts: ImportCounts, errors: { sourceMessageId: string; code: string }[]): Promise<void> {
    for (const error of errors) {
      await this.pool.query('INSERT INTO import_run_error (run_id, source_message_id, error_code) VALUES ($1, $2, $3)', [runId, error.sourceMessageId, error.code]);
    }
    await this.pool.query("UPDATE import_run SET status = 'done', folder_counts = $2, skipped_count = $3, draft_count = $4 WHERE id = $1", [
      runId,
      JSON.stringify({ source: counts.sourceCounts, view: counts.viewCounts }),
      counts.skipped,
      counts.drafts,
    ]);
  }

  async fail(runId: string): Promise<void> {
    await this.pool.query("UPDATE import_run SET status = 'error' WHERE id = $1", [runId]);
  }

  // message_id (hoặc id thư nguồn) đã chép bởi các lượt chạy thật trước từ cùng nguồn (SPEC-3/R-27: chạy lại không trùng).
  async copiedKeys(source: string): Promise<Set<string>> {
    const { rows } = await this.pool.query<{ message_id: string }>(
      'SELECT i.message_id FROM import_run_item i JOIN import_run r ON r.id = i.run_id WHERE r.source = $1 AND r.dry_run = false',
      [source],
    );
    return new Set(rows.map((row) => row.message_id));
  }

  // SPEC-3/R-26, DSN-1/RZ-70: một thư đã chép vào hub, trong một giao dịch: import_run_item, bản ghi sở hữu import_run cho alias đích
  // (ngoại lệ R-01 chỉ cho alias đích) và trạng thái đầu của alias (đọc theo nguồn; Inbox, Sent ở view active, còn lại imported).
  async recordImported(message: ImportedMessage): Promise<void> {
    await withTransaction(this.pool, async (tx) => {
      await tx.query('INSERT INTO import_run_item (run_id, message_id) VALUES ($1, $2)', [message.runId, message.key]);
      await tx.query(
        "INSERT INTO message_ownership (alias_id, gmail_message_id, source, import_run_id) VALUES ($1, $2, 'import_run', $3) ON CONFLICT DO NOTHING",
        [message.aliasId, message.gmailMessageId, message.runId],
      );
      await tx.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (alias_id, gmail_message_id) DO NOTHING`,
        [message.aliasId, message.gmailMessageId, message.read, message.view === 'sent', message.view === 'imported' ? 'imported' : 'active', message.enteredViewAt],
      );
    });
  }

  async find(runId: string): Promise<ImportRunView | undefined> {
    if (!UUID.test(runId)) return undefined;
    const { rows } = await this.pool.query<{
      id: string;
      dry_run: boolean;
      status: string;
      folder_counts: { source?: Record<SourceFolder, number>; view?: Record<TargetView, number> };
      skipped_count: number;
      draft_count: number;
      errors: number;
    }>(
      'SELECT r.id, r.dry_run, r.status, r.folder_counts, r.skipped_count, r.draft_count, (SELECT COUNT(*)::int FROM import_run_error e WHERE e.run_id = r.id) AS errors FROM import_run r WHERE r.id = $1',
      [runId],
    );
    const row = rows[0];
    if (row === undefined) return undefined;
    return {
      id: row.id,
      dry_run: row.dry_run,
      status: row.status,
      view_counts: row.folder_counts.view ?? { inbox: 0, sent: 0, imported: 0 },
      source_counts: row.folder_counts.source ?? { inbox: 0, sent: 0, archived: 0, spam: 0, trash: 0 },
      skipped: row.skipped_count,
      drafts: row.draft_count,
      errors: row.errors,
    };
  }
}
