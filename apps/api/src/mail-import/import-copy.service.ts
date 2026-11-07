import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { GoogleAuthService } from '../google/google-auth.service';
import { DEFAULT_GMAIL_BASE_URL, GmailApiError, type GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import type { ImpersonationGate } from '../google/impersonation-gate';
import { GOOGLE_SCOPES } from '../google/scopes';
import type { ImportCounts, ImportRunRepository } from './import-run.repository';
import { importLabelsOf, placementOf } from './import-view-mapping';

const PAGE_SIZE = 500;

type RunError = { sourceMessageId: string; code: string };

// DSN-1/RZ-70, SPEC-3/R-26: chạy thật. Đọc hộp thư nhân viên (luồng conversion), chèn từng thư vào hub của alias đích bằng Gmail import
// (ngày gốc theo header Date, không qua bộ lọc spam), rồi ghi bản ghi sở hữu import_run và trạng thái đầu cho alias đích.
export class ImportCopyService {
  private readonly gmailBaseUrl: string;

  constructor(
    private readonly pool: Pool,
    private readonly runs: ImportRunRepository,
    private readonly mail: Pick<GmailMailClient, 'listMessages' | 'batchGetMetadata' | 'importMessage'>,
    private readonly gate: Pick<ImpersonationGate, 'grantConversionMailbox'>,
    private readonly auth: Pick<GoogleAuthService, 'getAccessToken'>,
    options: { gmailBaseUrl?: string } = {},
  ) {
    this.gmailBaseUrl = options.gmailBaseUrl ?? DEFAULT_GMAIL_BASE_URL;
  }

  async start(body: { source_mailbox?: unknown; target_alias_id?: unknown }): Promise<string> {
    const source = body.source_mailbox;
    const target = body.target_alias_id;
    if (typeof source !== 'string' || source.trim() === '' || typeof target !== 'string') throw new AppError(ErrorCode.BAD_REQUEST, 400);
    // SPEC-3/R-26: chép trước khi địa chỉ thành alias; địa chỉ đã là alias thì 409 (DSN-1/API-82).
    const alias = await this.pool.query("SELECT 1 FROM account WHERE lower(address) = lower($1) AND role = 'alias'", [source]);
    if ((alias.rowCount ?? 0) > 0) throw new AppError(ErrorCode.CONFLICT, 409);
    const hub = await this.pool.query<{ address: string }>(
      "SELECT h.address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id::text = $1 AND a.role = 'alias'",
      [target],
    );
    const hubAddress = hub.rows[0]?.address;
    if (hubAddress === undefined) throw new AppError(ErrorCode.BAD_REQUEST, 400);

    const runId = await this.runs.create({ source, targetAliasId: target, dryRun: false });
    // DSN-1/RZ-36: hộp thư nhân viên chỉ được mạo danh trong luồng conversion, trong lúc lượt chạy diễn ra.
    const release = this.gate.grantConversionMailbox(source);
    try {
      const { counts, errors } = await this.copy(runId, source, target, hubAddress);
      await this.runs.finish(runId, counts, errors);
    } catch (error) {
      await this.runs.fail(runId);
      throw error;
    } finally {
      release();
    }
    return runId;
  }

  private async copy(runId: string, source: string, aliasId: string, hubAddress: string): Promise<{ counts: ImportCounts; errors: RunError[] }> {
    const from = { flow: GOOGLE_FLOW.conversion, mailbox: source };
    const to = { flow: GOOGLE_FLOW.hub, mailbox: hubAddress };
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
      const page = await this.mail.listMessages(from, { includeSpamTrash: true, maxResults: PAGE_SIZE, ...(pageToken === undefined ? {} : { pageToken }) });
      const items = await this.mail.batchGetMetadata(
        from,
        page.messages.map((message) => message.id),
        ['Message-ID'],
      );
      for (const item of items) {
        if ('error' in item) {
          errors.push({ sourceMessageId: item.id, code: item.error instanceof GmailApiError ? item.error.reason : 'error' });
          continue;
        }
        const labelIds = item.message.labelIds ?? [];
        // SPEC-3/R-26: draft không chép, chỉ đếm và báo trong ImportRun.
        const placement = placementOf(labelIds);
        if (placement.kind === 'draft') {
          counts.drafts += 1;
          continue;
        }
        const key = item.message.payload?.headers?.find((header) => header.name.toLowerCase() === 'message-id')?.value ?? item.id;
        if (copied.has(key)) {
          counts.skipped += 1;
          continue;
        }
        const raw = await this.raw(from, item.id);
        // SPEC-3/R-26: giữ ngày gốc (internalDateSource dateHeader), không để Gmail xếp lại vào Spam; label theo importLabelsOf.
        const imported = await this.mail.importMessage(to, raw, {
          internalDateSource: 'dateHeader',
          neverMarkSpam: true,
          labelIds: importLabelsOf(labelIds, placement.view),
        });
        await this.runs.recordImported({
          runId,
          aliasId,
          key,
          gmailMessageId: imported.id,
          read: !labelIds.includes('UNREAD'),
          view: placement.view,
          // SPEC-3/R-26: view imported không có cửa sổ 30 ngày; thời điểm vào view là ngày gốc của thư.
          enteredViewAt: new Date(Number(item.message.internalDate ?? Date.now())),
        });
        copied.add(key);
        counts.sourceCounts[placement.folder] += 1;
        counts.viewCounts[placement.view] += 1;
      }
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return { counts, errors };
  }

  // Byte RFC 5322 nguyên vẹn của thư nguồn (format=raw). GmailMailClient chưa có thao tác này; token vẫn xin qua cổng mạo danh ở mỗi lần.
  private async raw(ref: { flow: typeof GOOGLE_FLOW.conversion; mailbox: string }, id: string): Promise<Buffer> {
    const token = await this.auth.getAccessToken({ flow: ref.flow, mailbox: ref.mailbox, scope: GOOGLE_SCOPES.gmail_modify });
    let response: Response;
    try {
      response = await fetch(`${this.gmailBaseUrl}/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=raw`, {
        headers: { authorization: `Bearer ${token}` },
        redirect: 'error',
      });
    } catch {
      throw new GmailApiError(0, 'network_error');
    }
    if (!response.ok) throw new GmailApiError(response.status, `http_${response.status}`);
    const body = (await response.json()) as { raw?: unknown };
    if (typeof body.raw !== 'string') throw new GmailApiError(response.status, 'invalid_response');
    return Buffer.from(body.raw, 'base64url');
  }
}
