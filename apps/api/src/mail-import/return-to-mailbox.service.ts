import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { DirectoryClient } from '../google/directory.client';
import { GmailApiError, type GmailMailboxRef, type GmailMailClient } from '../google/gmail-mail.client';
import { GoogleNotFoundError } from '../google/google-errors';
import { GOOGLE_FLOW } from '../google/google-flow';
import type { ImpersonationGate } from '../google/impersonation-gate';
import type { AddressLock } from '../provisioning/address-lock';
import { type Sleep, withBackoff } from './backoff';
import type { ReturnStepsService } from './return-steps.service';

// SPEC-3/AC-127: tên nhãn người dùng của thư ở view Imported trên hộp thư thật.
const IMPORTED_LABEL = 'Imported';
const UNSEARCHABLE = /[\s"(){}<>\\\u0000-\u001f\u007f]/;

type View = 'active' | 'spam' | 'trash' | 'imported' | 'purged';
type StateRow = { gmail_message_id: string; read: boolean; sent_by_alias: boolean; view: View };
type Mail = Pick<GmailMailClient, 'listMessages' | 'getMessageMetadata' | 'getMessageRaw' | 'importMessage' | 'modifyMessage' | 'listLabels' | 'createLabel'>;

export interface ReturnCopyCounts {
  copied: number;
  modified: number;
  trashedOriginals: number;
}

// DSN-1/API-86, DSN-1/RZ-76, SPEC-3/R-32: alias trở lại hộp thư thật. Có `steps` thì chạy đủ thứ tự bước (gỡ group, đổi tên hoặc tạo tài khoản,
// chép bù) của ReturnStepsService; không có thì chỉ chép vào tài khoản cũ (phần chép của PLAN-4/TK-55).
export class ReturnToMailboxService {
  private readonly sleep: Sleep | undefined;
  private readonly steps: Pick<ReturnStepsService, 'run'> | undefined;

  constructor(
    private readonly pool: Pool,
    private readonly mail: Mail,
    private readonly directory: Pick<DirectoryClient, 'getUser'>,
    private readonly gate: Pick<ImpersonationGate, 'grantConversionMailbox'>,
    private readonly lock: Pick<AddressLock, 'run'>,
    options: { sleep?: Sleep; steps?: Pick<ReturnStepsService, 'run'> } = {},
  ) {
    this.sleep = options.sleep;
    this.steps = options.steps;
  }

  async start(aliasId: string): Promise<string> {
    const alias = await this.pool.query<{ address: string; display_name: string; hub_address: string }>(
      "SELECT a.address, a.display_name, h.address AS hub_address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id::text = $1 AND a.role = 'alias'",
      [aliasId],
    );
    const row = alias.rows[0];
    if (row === undefined) throw new AppError(ErrorCode.NOT_FOUND, 404);
    // DSN-1/RZ-76: giữ khóa theo địa chỉ alias (RZ-25 bước 1) suốt lượt chạy; lần thứ hai 409 đang xử lý.
    return this.lock.run(row.address, async () => {
      const renamed = await this.oldAccount(aliasId);
      const steps = this.steps;
      if (renamed === undefined && steps === undefined) throw new AppError('NOT_IMPLEMENTED', 501);
      const run = await this.pool.query<{ id: string }>(
        "INSERT INTO import_run (kind, source, target_alias_id, dry_run, status) VALUES ('return_to_mailbox', $1, $2, false, 'running') RETURNING id",
        [row.address, aliasId],
      );
      const runId = run.rows[0]!.id;
      // DSN-1/RZ-36: tài khoản cũ đã đổi tên và địa chỉ đích chỉ được mạo danh trong lúc lượt chạy diễn ra.
      const releases = [...(renamed === undefined ? [] : [renamed]), ...(steps === undefined ? [] : [row.address])].map((mailbox) =>
        this.gate.grantConversionMailbox(mailbox),
      );
      try {
        // DSN-1/API-87: số đếm cộng qua lần chép và lần chép bù.
        const counts: ReturnCopyCounts = { copied: 0, modified: 0, trashedOriginals: 0 };
        const copy = async (target: string): Promise<void> => {
          const done = await this.copyTo(aliasId, row.hub_address, target);
          counts.copied += done.copied;
          counts.modified += done.modified;
          counts.trashedOriginals += done.trashedOriginals;
        };
        if (steps === undefined) await copy(renamed!);
        else await steps.run({ runId, address: row.address, displayName: row.display_name, renamed, copy });
        await this.pool.query("UPDATE import_run SET status = 'done', folder_counts = $2 WHERE id = $1", [runId, JSON.stringify(counts)]);
      } catch (error) {
        await this.pool.query("UPDATE import_run SET status = 'error' WHERE id = $1", [runId]);
        throw error;
      } finally {
        for (const release of releases) release();
      }
      return runId;
    });
  }

  // DSN-1/RZ-76: tài khoản cũ còn khi dòng `conversion` mới nhất của alias có renamed_address, deleted_at NULL và Directory tìm thấy nó.
  private async oldAccount(aliasId: string): Promise<string | undefined> {
    const { rows } = await this.pool.query<{ renamed_address: string | null; deleted_at: Date | null }>(
      'SELECT c.renamed_address, c.deleted_at FROM conversion c JOIN admin_job j ON j.id = c.job_id WHERE c.account_id = $1 ORDER BY j.created_at DESC LIMIT 1',
      [aliasId],
    );
    const latest = rows[0];
    if (latest === undefined || latest.deleted_at !== null || latest.renamed_address === null) return undefined;
    try {
      await this.directory.getUser(GOOGLE_FLOW.hub, latest.renamed_address);
    } catch (error) {
      if (error instanceof GoogleNotFoundError) return undefined;
      throw error;
    }
    return latest.renamed_address;
  }

  // SPEC-3/R-32: chép thư có alias_message_state của alias (chỉ thư qua SPEC-3/R-01 của alias đó, mọi view trừ purged) vào `target`
  // theo trạng thái app; thư đã có cùng Message-ID ở đích thì sửa nhãn bản đó thay vì chép bản thứ hai.
  async copyTo(aliasId: string, hubAddress: string, target: string): Promise<ReturnCopyCounts> {
    const hub: GmailMailboxRef = { flow: GOOGLE_FLOW.hub, mailbox: hubAddress };
    const to: GmailMailboxRef = { flow: GOOGLE_FLOW.conversion, mailbox: target };
    const retry = <T>(fn: () => Promise<T>): Promise<T> => withBackoff(fn, { sleep: this.sleep });
    const counts: ReturnCopyCounts = { copied: 0, modified: 0, trashedOriginals: 0 };
    const { rows } = await this.pool.query<StateRow>(
      'SELECT gmail_message_id, read, sent_by_alias, view FROM alias_message_state WHERE alias_id = $1 ORDER BY entered_view_at, gmail_message_id',
      [aliasId],
    );
    const conversionKeys = await this.conversionKeys(aliasId);
    let importedLabel: string | undefined;

    for (const state of rows) {
      let meta;
      try {
        meta = await retry(() => this.mail.getMessageMetadata(hub, state.gmail_message_id, ['Message-ID']));
      } catch (error) {
        if (error instanceof GmailApiError && error.status === 404) continue;
        throw error;
      }
      const messageId = meta.payload?.headers?.find((header) => header.name.toLowerCase() === 'message-id')?.value;
      const existing = messageId === undefined ? [] : await this.findByMessageId(to, messageId);

      if (state.view === 'purged') {
        // DSN-1/RZ-76, SPEC-3/AC-143: thư đã purged không chép; bản gốc còn ở tài khoản cũ (Message-ID trong import_run_item của lần chuyển đổi) vào Trash.
        if (messageId === undefined || !conversionKeys.has(messageId)) continue;
        for (const id of existing) {
          await retry(() => this.mail.modifyMessage(to, id, { addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] }));
          counts.trashedOriginals += 1;
        }
        continue;
      }

      if (state.view === 'imported' && importedLabel === undefined) importedLabel = await this.importedLabelId(to);
      // SPEC-3/R-32: nhãn theo trạng thái app (đã đọc, Inbox hay Sent, Spam, Trash, "Imported"); sao theo thư trên hub.
      const labels = this.labelsOf(state, (meta.labelIds ?? []).includes('STARRED'), importedLabel);

      if (existing.length > 0) {
        // SPEC-3/AC-127, AC-140: không chép bản thứ hai; bản đã có được sửa cho khớp trạng thái app.
        const managed = ['INBOX', 'SPAM', 'TRASH', 'UNREAD', 'STARRED', ...(importedLabel === undefined ? [] : [importedLabel])];
        const remove = managed.filter((label) => !labels.includes(label));
        for (const id of existing) {
          await retry(() => this.mail.modifyMessage(to, id, { addLabelIds: labels, removeLabelIds: remove }));
        }
        counts.modified += 1;
        continue;
      }

      const raw = await retry(() => this.mail.getMessageRaw(hub, state.gmail_message_id));
      await retry(() => this.mail.importMessage(to, raw, { internalDateSource: 'dateHeader', neverMarkSpam: true, labelIds: labels }));
      counts.copied += 1;
    }
    return counts;
  }

  private labelsOf(state: StateRow, starred: boolean, importedLabel: string | undefined): string[] {
    const labels: string[] = [];
    if (state.view === 'active') labels.push(state.sent_by_alias ? 'SENT' : 'INBOX');
    else if (state.view === 'spam') labels.push('SPAM');
    // SPEC-3/AC-135: thư lan@ đã xóa ở Trash của hộp thư thật, không ở Inbox.
    else if (state.view === 'trash') labels.push('TRASH');
    else if (state.view === 'imported' && importedLabel !== undefined) labels.push(importedLabel);
    if (!state.read) labels.push('UNREAD');
    if (starred) labels.push('STARRED');
    return labels;
  }

  private async findByMessageId(ref: GmailMailboxRef, messageId: string): Promise<string[]> {
    const bare = messageId.trim().replace(/^<(.*)>$/s, '$1');
    if (bare === '' || UNSEARCHABLE.test(bare)) return [];
    const page = await withBackoff(() => this.mail.listMessages(ref, { q: `rfc822msgid:${bare}`, includeSpamTrash: true }), { sleep: this.sleep });
    return page.messages.map((message) => message.id);
  }

  // DSN-1/RZ-76: nhãn người dùng "Imported" tìm theo tên, chưa có thì tạo.
  private async importedLabelId(ref: GmailMailboxRef): Promise<string> {
    const found = (await withBackoff(() => this.mail.listLabels(ref), { sleep: this.sleep })).find((label) => label.name === IMPORTED_LABEL);
    if (found !== undefined) return found.id;
    return (await withBackoff(() => this.mail.createLabel(ref, IMPORTED_LABEL), { sleep: this.sleep })).id;
  }

  private async conversionKeys(aliasId: string): Promise<Set<string>> {
    const { rows } = await this.pool.query<{ message_id: string }>(
      "SELECT i.message_id FROM import_run_item i JOIN import_run r ON r.id = i.run_id WHERE r.target_alias_id = $1 AND r.kind = 'import' AND r.dry_run = false",
      [aliasId],
    );
    return new Set(rows.map((row) => row.message_id));
  }
}
