import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { GmailApiError, type GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import type { ImpersonationGate } from '../google/impersonation-gate';
import type { ImportCounts, ImportRunRepository } from './import-run.repository';
import { placementOf } from './import-view-mapping';

const PAGE_SIZE = 500;

type RunError = { sourceMessageId: string; code: string };

// DSN-1/API-82, DSN-1/RZ-70: chạy thử chỉ đọc hộp thư nguồn và ghi số đếm vào import_run; không gọi ghi Gmail nào.
export class ImportDryRunService {
  constructor(
    private readonly pool: Pool,
    private readonly runs: ImportRunRepository,
    private readonly mail: Pick<GmailMailClient, 'listMessages' | 'batchGetMetadata'>,
    private readonly gate: Pick<ImpersonationGate, 'grantConversionMailbox'>,
  ) {}

  async start(body: { source_mailbox?: unknown; target_alias_id?: unknown; dry_run?: unknown }): Promise<string> {
    const source = body.source_mailbox;
    if (typeof source !== 'string' || source.trim() === '') throw new AppError(ErrorCode.BAD_REQUEST, 400);
    const target = body.target_alias_id ?? null;
    if (target !== null && typeof target !== 'string') throw new AppError(ErrorCode.BAD_REQUEST, 400);
    // Chép thật thuộc PLAN-4/TK-51.
    if (body.dry_run !== true) throw new AppError('NOT_IMPLEMENTED', 501);

    // SPEC-3/R-26: chép trước khi địa chỉ thành alias; địa chỉ đã là alias thì 409 (DSN-1/API-82).
    const alias = await this.pool.query("SELECT 1 FROM account WHERE lower(address) = lower($1) AND role = 'alias'", [source]);
    if ((alias.rowCount ?? 0) > 0) throw new AppError(ErrorCode.CONFLICT, 409);
    if (target !== null) {
      const found = await this.pool.query("SELECT 1 FROM account WHERE id::text = $1 AND role = 'alias'", [target]);
      if ((found.rowCount ?? 0) === 0) throw new AppError(ErrorCode.BAD_REQUEST, 400);
    }

    const runId = await this.runs.create({ source, targetAliasId: target, dryRun: true });
    // DSN-1/RZ-36: hộp thư nhân viên chỉ được mạo danh trong luồng conversion, trong lúc lượt chạy thử diễn ra.
    const release = this.gate.grantConversionMailbox(source);
    try {
      const { counts, errors } = await this.count(source);
      await this.runs.finish(runId, counts, errors);
    } catch (error) {
      await this.runs.fail(runId);
      throw error;
    } finally {
      release();
    }
    return runId;
  }

  private async count(source: string): Promise<{ counts: ImportCounts; errors: RunError[] }> {
    const ref = { flow: GOOGLE_FLOW.conversion, mailbox: source };
    const copied = await this.runs.copiedKeys(source);
    const counts: ImportCounts = {
      sourceCounts: { inbox: 0, sent: 0, archived: 0, spam: 0, trash: 0 },
      viewCounts: { inbox: 0, sent: 0, imported: 0 },
      skipped: 0,
      drafts: 0,
    };
    const errors: RunError[] = [];
    let pageToken: string | undefined;
    do {
      const page = await this.mail.listMessages(ref, { includeSpamTrash: true, maxResults: PAGE_SIZE, ...(pageToken === undefined ? {} : { pageToken }) });
      // Chỉ xin header Message-ID (khóa chạy lại không trùng); tiêu đề, người gửi hay nội dung không được đọc.
      const items = await this.mail.batchGetMetadata(
        ref,
        page.messages.map((message) => message.id),
        ['Message-ID'],
      );
      for (const item of items) {
        if ('error' in item) {
          errors.push({ sourceMessageId: item.id, code: item.error instanceof GmailApiError ? item.error.reason : 'error' });
          continue;
        }
        // SPEC-3/R-26: view đích theo label nguồn; draft đếm riêng.
        const placement = placementOf(item.message.labelIds ?? []);
        if (placement.kind === 'draft') {
          counts.drafts += 1;
          continue;
        }
        const messageId = item.message.payload?.headers?.find((header) => header.name.toLowerCase() === 'message-id')?.value;
        if (copied.has(messageId ?? item.id)) {
          counts.skipped += 1;
          continue;
        }
        counts.sourceCounts[placement.folder] += 1;
        counts.viewCounts[placement.view] += 1;
      }
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return { counts, errors };
  }
}
