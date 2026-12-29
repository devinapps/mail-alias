import type { Pool } from 'pg';
import { withTransaction } from '../db/transaction';
import { GmailApiError, type GmailMailClient, type GmailMessage } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { extractAddresses, normalizeAddress } from './address';
import { MailIndexRepository } from './mail-index.repository';
import { RELAY_HEADERS, sentByHub } from './ownership';
import { type IndexedMessage, initialStates } from './state-writer';

// Bcc không bao giờ được hỏi (DSN-1/RZ-45).
const HEADERS = ['From', 'To', 'Cc', 'Delivered-To', ...RELAY_HEADERS];
const LIST_PAGE_SIZE = 500;
// SPEC-3/R-31: Gmail giới hạn tốc độ (429) thì chờ rồi thử lại thay vì dừng cả lệnh; chờ theo Retry-After, không có thì lũy tiến 1s, 2s, 4s... tối đa 30s.
const DEFAULT_MAX_ATTEMPTS = 6;
const MAX_BACKOFF_MS = 30_000;
const MAX_RETRY_AFTER_MS = 60_000;

// SPEC-3/R-31: lấy metadata theo lô nhỏ và nghỉ giữa các lô để không vượt hạn mức tốc độ của Gmail (mỗi thư lấy tốn đơn vị hạn mức).
const DEFAULT_BATCH_SIZE = 25;
const DEFAULT_PAUSE_MS = 600;

export interface LegacyStateInitOptions {
  sleep?: (ms: number) => Promise<void>;
  maxAttempts?: number;
  batchSize?: number;
  pauseMs?: number;
}
// SPEC-3/R-31: hai label chung của app cũ không bao giờ thành Spam hay Trash ở app mới.
const LEGACY_LABELS = ['SPAM', 'TRASH'];

interface HubRef {
  id: string;
  address: string;
}

// SPEC-3/R-31: thử lại khi Gmail trả 429; hết số lần thì ném lỗi 429 gốc. Lỗi khác ném ngay.
export async function retryOn429<T>(call: () => Promise<T>, sleep: (ms: number) => Promise<void>, maxAttempts = DEFAULT_MAX_ATTEMPTS): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof GmailApiError && error.status === 429) || attempt >= maxAttempts) throw error;
      const wait = error.retryAfterSeconds !== undefined ? Math.min(error.retryAfterSeconds * 1000, MAX_RETRY_AFTER_MS) : Math.min(1000 * 2 ** (attempt - 1), MAX_BACKOFF_MS);
      await sleep(wait);
    }
  }
}

// SPEC-3/R-31, DSN-1/RZ-75: khởi tạo alias_message_state cho mọi thư hiện có của mọi hub đang bật, với mọi alias sở hữu thư (SPEC-3/R-01):
// read theo UNREAD; thư gắn SPAM hoặc TRASH vào imported và gỡ hai label đó qua client Gmail (CMP-05); còn lại active. Không chuyển dữ liệu mail nào khác.
// Dòng trạng thái đã có giữ nguyên (ON CONFLICT DO NOTHING) nên chạy lại không ghi đè thao tác của alias; lệnh phải chạy trước khi đồng bộ mail bật.
export class LegacyStateInit {
  private readonly repository = new MailIndexRepository();

  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxAttempts: number;
  private readonly batchSize: number;
  private readonly pauseMs: number;

  constructor(
    private readonly pool: Pool,
    private readonly gmail: GmailMailClient,
    options: LegacyStateInitOptions = {},
  ) {
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
    this.batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
    this.pauseMs = options.pauseMs ?? DEFAULT_PAUSE_MS;
  }

  private retrying<T>(call: () => Promise<T>): Promise<T> {
    return retryOn429(call, this.sleep, this.maxAttempts);
  }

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
      const page = await this.retrying(() => this.gmail.listMessages(ref, { includeSpamTrash: true, maxResults: LIST_PAGE_SIZE, ...(pageToken === undefined ? {} : { pageToken }) }));
      const messages: IndexedMessage[] = [];
      const ids = page.messages.map((message) => message.id);
      const items: Awaited<ReturnType<GmailMailClient['batchGetMetadata']>> = [];
      for (let start = 0; start < ids.length; start += this.batchSize) {
        if (start > 0) await this.sleep(this.pauseMs);
        items.push(
          ...(await this.retrying(async () => {
            const result = await this.gmail.batchGetMetadata(ref, ids.slice(start, start + this.batchSize), HEADERS);
            // Một phần của lô bị 429: thử lại cả lô nhỏ (idempotent), không dừng lệnh.
            const limited = result.find((item) => !('message' in item) && item.error instanceof GmailApiError && item.error.status === 429);
            if (limited !== undefined && !('message' in limited)) throw limited.error;
            return result;
          })),
        );
      }
      for (const item of items) {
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
          await this.retrying(() => this.gmail.modifyMessage(ref, message.id, { removeLabelIds: LEGACY_LABELS }));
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
  const from = sentByHub(headers, labels) ? extractAddresses(valuesOf('from'))[0] : undefined;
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
