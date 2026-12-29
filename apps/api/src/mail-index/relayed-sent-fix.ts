import type { Pool } from 'pg';
import { withTransaction } from '../db/transaction';
import { GmailApiError, type GmailMailClient, type GmailMessage } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { normalizeAddress } from './address';
import { retryOn429 } from './legacy-state-init';
import { MailIndexRepository } from './mail-index.repository';
import { RELAY_HEADERS, ownerAddresses, sentByHub } from './ownership';

const HEADERS = ['To', 'Cc', 'Delivered-To', ...RELAY_HEADERS];
// Cùng nhịp với migrate-mail-state: lô nhỏ và nghỉ giữa các lô để không vượt hạn mức Gmail.
const BATCH_SIZE = 25;
const DEFAULT_PAUSE_MS = 600;

export interface RelayedSentResult {
  // Thư đang mang cờ đã gửi được đọc lại header.
  checked: number;
  // Dòng trạng thái chuyển về thư đến (chạy thử: số dòng sẽ chuyển).
  moved: number;
  // Thư Groups mà alias không phải người nhận theo SPEC-3/R-01: để nguyên.
  skipped: number;
}

interface HubRef {
  id: string;
  address: string;
}

interface SentState {
  gmail_message_id: string;
  alias_id: string;
  address: string;
}

// SPEC-3/R-01: bản cũ coi mọi thư SENT có From là alias là alias đã gửi, kể cả bản Google Groups đổi From. Đọc lại header các thư đang mang
// cờ đã gửi và bỏ cờ cho thư đi qua danh sách; `read` và `view` giữ nguyên. Chạy lại an toàn: dòng đã sửa không còn mang cờ.
export class RelayedSentFix {
  private readonly repository = new MailIndexRepository();
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly pauseMs: number;

  constructor(
    private readonly pool: Pool,
    private readonly gmail: GmailMailClient,
    options: { sleep?: (ms: number) => Promise<void>; pauseMs?: number } = {},
  ) {
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.pauseMs = options.pauseMs ?? DEFAULT_PAUSE_MS;
  }

  async run({ apply }: { apply: boolean }): Promise<RelayedSentResult> {
    const total: RelayedSentResult = { checked: 0, moved: 0, skipped: 0 };
    const { rows: hubs } = await this.pool.query<HubRef>("SELECT id, address FROM hub WHERE state = 'enabled' ORDER BY address");
    for (const hub of hubs) await this.runHub(hub, apply, total);
    return total;
  }

  private async runHub(hub: HubRef, apply: boolean, total: RelayedSentResult): Promise<void> {
    const ref = { flow: GOOGLE_FLOW.hub, mailbox: hub.address };
    const { rows } = await this.pool.query<SentState>(
      `SELECT s.gmail_message_id, s.alias_id, a.address
         FROM alias_message_state s JOIN account a ON a.id = s.alias_id
        WHERE a.hub_id = $1 AND s.sent_by_alias`,
      [hub.id],
    );
    const ids = [...new Set(rows.map((row) => row.gmail_message_id))];
    for (let start = 0; start < ids.length; start += BATCH_SIZE) {
      if (start > 0) await this.sleep(this.pauseMs);
      const batch = ids.slice(start, start + BATCH_SIZE);
      for (const message of await this.fetch(ref, batch)) {
        total.checked += 1;
        const headers = message.payload?.headers ?? [];
        if (sentByHub(headers, ['SENT'])) continue;
        await this.moveToReceived(hub.id, message.id, headers, rows.filter((row) => row.gmail_message_id === message.id), apply, total);
      }
    }
  }

  // Thư đã bị xóa khỏi Gmail (404) thì bỏ qua; lỗi khác dừng lệnh.
  private fetch(ref: { flow: typeof GOOGLE_FLOW.hub; mailbox: string }, ids: string[]): Promise<GmailMessage[]> {
    return retryOn429(async () => {
      const messages: GmailMessage[] = [];
      for (const item of await this.gmail.batchGetMetadata(ref, ids, HEADERS)) {
        if ('message' in item) messages.push(item.message);
        else if (!(item.error instanceof GmailApiError && item.error.status === 404)) throw item.error;
      }
      return messages;
    }, this.sleep);
  }

  private async moveToReceived(
    hubId: string,
    messageId: string,
    headers: readonly { name: string; value: string }[],
    states: readonly SentState[],
    apply: boolean,
    total: RelayedSentResult,
  ): Promise<void> {
    await withTransaction(this.pool, async (tx) => {
      const owners = (await this.repository.ownersOf(tx, hubId, [messageId])).get(messageId) ?? new Set<string>();
      const recipients = new Set(ownerAddresses(headers));
      const received = states.filter((state) => owners.has(state.alias_id) || recipients.has(normalizeAddress(state.address)));
      total.moved += received.length;
      total.skipped += states.length - received.length;
      if (!apply || received.length === 0) return;
      await tx.query('UPDATE alias_message_state SET sent_by_alias = false WHERE gmail_message_id = $1 AND alias_id = ANY($2::uuid[])', [
        messageId,
        received.map((state) => state.alias_id),
      ]);
      await tx.query('UPDATE message_index SET from_address = NULL WHERE hub_id = $1 AND id = $2', [hubId, messageId]);
    });
  }
}
