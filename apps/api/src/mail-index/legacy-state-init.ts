import type { Pool } from 'pg';
import { withTransaction } from '../db/transaction';
import { GmailApiError, type GmailMailClient, type GmailMessage } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { extractAddresses, normalizeAddress } from './address';
import { MailIndexRepository } from './mail-index.repository';
import { type IndexedMessage, initialStates } from './state-writer';

// Bcc không bao giờ được hỏi (DSN-1/RZ-45).
const HEADERS = ['From', 'To', 'Cc', 'Delivered-To'];
const LIST_PAGE_SIZE = 500;
// SPEC-3/R-31: hai label chung của app cũ không bao giờ thành Spam hay Trash ở app mới.
const LEGACY_LABELS = ['SPAM', 'TRASH'];

interface HubRef {
  id: string;
  address: string;
}

// SPEC-3/R-31, DSN-1/RZ-75: khởi tạo alias_message_state cho mọi thư hiện có của mọi hub đang bật, với mọi alias sở hữu thư (SPEC-3/R-01):
// read theo UNREAD; thư gắn SPAM hoặc TRASH vào imported và gỡ hai label đó qua client Gmail (CMP-05); còn lại active. Không chuyển dữ liệu mail nào khác.
// Dòng trạng thái đã có giữ nguyên (ON CONFLICT DO NOTHING) nên chạy lại không ghi đè thao tác của alias; lệnh phải chạy trước khi đồng bộ mail bật.
export class LegacyStateInit {
  private readonly repository = new MailIndexRepository();

  constructor(
    private readonly pool: Pool,
    private readonly gmail: GmailMailClient,
  ) {}

  // Trả số dòng trạng thái đã tạo. `now` là thời điểm chuyển t0, dùng làm entered_view_at của thư vào imported.
  async run(now: Date): Promise<number> {
    const { rows: hubs } = await this.pool.query<HubRef>("SELECT id, address FROM hub WHERE state = 'enabled' ORDER BY address");
    let created = 0;
    for (const hub of hubs) created += await this.runHub(hub, now);
    return created;
  }

  private async runHub(hub: HubRef, now: Date): Promise<number> {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    let created = 0;
    let pageToken: string | undefined;
    do {
      const page = await this.gmail.listMessages(ref, { includeSpamTrash: true, maxResults: LIST_PAGE_SIZE, ...(pageToken === undefined ? {} : { pageToken }) });
      const messages: IndexedMessage[] = [];
      for (const item of await this.gmail.batchGetMetadata(ref, page.messages.map((message) => message.id), HEADERS)) {
        if ('message' in item) messages.push(toIndexed(item.message));
        // Thư đã bị xóa khỏi Gmail giữa list và get.
        else if (!(item.error instanceof GmailApiError && item.error.status === 404)) throw item.error;
      }
      const owned = await withTransaction(this.pool, async (tx) => {
        const aliases = await this.repository.aliasesOfHub(tx, hub.id);
        const owners = await this.repository.ownersOf(tx, hub.id, messages.map((message) => message.id));
        const withOwner: IndexedMessage[] = [];
        for (const message of messages) {
          await this.repository.upsertMessage(tx, hub.id, message);
          const legacy = message.labels.some((label) => LEGACY_LABELS.includes(label));
          const states = initialStates(message, aliases, owners.get(message.id) ?? new Set(), false);
          if (legacy && states.length > 0) withOwner.push(message);
          for (const state of states) {
            // SPEC-3/R-31: UNREAD thành chưa đọc; SPAM hay TRASH vào imported, không có cửa sổ 30 ngày.
            const { rowCount } = await tx.query(
              `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
               VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (alias_id, gmail_message_id) DO NOTHING`,
              [state.aliasId, message.id, !message.labels.includes('UNREAD'), state.sentByAlias, legacy ? 'imported' : 'active', legacy ? now : state.enteredViewAt],
            );
            created += rowCount ?? 0;
          }
        }
        return withOwner;
      });
      // SPEC-3/R-31: gỡ SPAM và TRASH khỏi thư có alias sở hữu; thư không thuộc alias nào giữ nguyên label.
      for (const message of owned) {
        try {
          await this.gmail.modifyMessage(ref, message.id, { removeLabelIds: LEGACY_LABELS });
        } catch (error) {
          if (!(error instanceof GmailApiError && error.status === 404)) throw error;
          continue;
        }
        await withTransaction(this.pool, (tx) =>
          this.repository.upsertMessage(tx, hub.id, { ...message, labels: message.labels.filter((label) => !LEGACY_LABELS.includes(label)) }),
        );
      }
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return created;
  }
}

// Cùng cách tách header với chỉ mục (SPEC-3/R-02, DSN-1/RZ-46).
function toIndexed(message: GmailMessage): IndexedMessage {
  const headers = message.payload?.headers ?? [];
  const valuesOf = (name: string): string[] => headers.filter((h) => h.name.trim().toLowerCase() === name).map((h) => h.value);
  const labels = message.labelIds ?? [];
  const internalDate = Number(message.internalDate);
  if (!Number.isSafeInteger(internalDate)) throw new Error(`Gmail message ${message.id} has no valid internalDate`);
  const from = labels.includes('SENT') ? extractAddresses(valuesOf('from'))[0] : undefined;
  return {
    id: message.id,
    threadId: message.threadId,
    internalDate,
    labels,
    to: extractAddresses(valuesOf('to')),
    cc: extractAddresses(valuesOf('cc')),
    deliveredTo: extractAddresses(valuesOf('delivered-to')),
    from: from !== undefined && from === normalizeAddress(from) ? from : null,
  };
}
