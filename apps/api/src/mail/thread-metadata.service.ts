import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { createLogger } from '../common/logging/logger';
import { PG_POOL } from '../db/db.module';
import { GmailMailClient } from '../google/gmail-mail.client';
import type { GmailMessage } from '../google/gmail-mail.types';
import { GOOGLE_FLOW } from '../google/google-flow';
import type { MailView } from './mail-view';
import type { ThreadIndexRow } from './thread-list.repository';
import { buildThreadRow, METADATA_HEADERS, type SentReply, type ThreadRow } from './thread-row';

// Xuất để test bắt dòng cảnh báo thư mồ côi.
export const logger = createLogger().child({ component: 'mail' });

export interface IndexedRows {
  threads: ThreadIndexRow[];
  newSince?: ThreadIndexRow[];
}

export interface EnrichedRows {
  threads: ThreadRow[];
  newSince?: ThreadRow[];
}

const MAX_LOGGED_ORPHAN_IDS = 5;

// SPEC-3/R-09, DSN-1/API-60: lỗi Google (hay chưa có client Google) là lỗi tạm thời 503, không bao giờ biến thành danh sách rỗng.
const unavailable = (): AppError => new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);

// DSN-1/RZ-51, DEC-18: chỉ mục không lưu tiêu đề, snippet và tên người gửi nên một lệnh batch `messages.get format=metadata`
// (Subject, From) cho mọi thư cần hiện của trang lấy ba trường đó.
@Injectable()
export class ThreadMetadataService {
  // Client Gmail do GoogleModule cung cấp (nối vào ứng dụng thuộc PLAN-3): chưa có thì dòng không dựng được và trả 503.
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Optional() private readonly client?: GmailMailClient,
  ) {}

  // Trang đầu và `newSince` dùng chung một lệnh batch. Không có hội thoại nào thì không chạm Google.
  async enrich(aliasId: string, alias: string, view: MailView, page: IndexedRows): Promise<EnrichedRows> {
    const rows = [...page.threads, ...(page.newSince ?? [])];
    if (rows.length === 0) return { threads: [], ...(page.newSince ? { newSince: [] } : {}) };
    if (!this.client) throw unavailable();

    const hub = await this.hubAddress(aliasId);
    const { fetched, orphans } = await this.fetchMetadata(hub, [...new Set(rows.flatMap((row) => row.messageIds))]);
    const replies = view === 'inbox' ? await this.sentReplies(aliasId, [...new Set(rows.map((row) => row.threadId))]) : new Map<string, SentReply[]>();
    // Hội thoại mà mọi thư của alias đều mồ côi bị ẩn. nextCursor do chỉ mục quyết định nên trang ít hơn 20 dòng vẫn không lặp, không sót.
    const build = (list: ThreadIndexRow[]): ThreadRow[] =>
      list.flatMap((row) => {
        const live = row.messageIds.filter((id) => !orphans.has(id));
        return live.length === 0 ? [] : [buildThreadRow({ ...row, messageIds: live }, fetched, replies.get(row.threadId) ?? [], alias)];
      });
    return { threads: build(page.threads), ...(page.newSince ? { newSince: build(page.newSince) } : {}) };
  }

  // Hộp thư hub của alias; alias không thuộc hub nào thì không có thư để liệt kê.
  private async hubAddress(aliasId: string): Promise<string> {
    const { rows } = await this.pool.query<{ address: string }>(
      'SELECT h.address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1',
      [aliasId],
    );
    if (!rows[0]) throw new AppError(ErrorCode.INTERNAL_ERROR, 500);
    return rows[0].address;
  }

  // Thư mồ côi (chỉ mục còn, Gmail trả 404 cho riêng thư đó) bị bỏ qua và ghi một cảnh báo tổng mỗi trang, chỉ mang số lượng và id thư; mọi lỗi khác của
  // từng thư và lỗi cả lệnh batch là 503 (SPEC-3/R-09).
  private async fetchMetadata(hub: string, ids: string[]): Promise<{ fetched: Map<string, GmailMessage>; orphans: Set<string> }> {
    const fetched = new Map<string, GmailMessage>();
    const orphans = new Set<string>();
    try {
      for (const item of await this.client!.batchGetMetadata({ flow: GOOGLE_FLOW.hub, mailbox: hub }, ids, METADATA_HEADERS)) {
        if (!('error' in item)) fetched.set(item.id, item.message);
        else if (item.error.status === 404) orphans.add(item.id);
        else throw item.error;
      }
    } catch (error) {
      logger.warn({ err: error }, 'Lệnh batch metadata của danh sách hội thoại thất bại');
      throw unavailable();
    }
    // Một dòng tổng mỗi trang (không phải mỗi thư mỗi lần tải): số lượng và tối đa 5 id đầu.
    if (orphans.size > 0) logger.warn({ orphanCount: orphans.size, messageIds: [...orphans].slice(0, MAX_LOGGED_ORPHAN_IDS) }, 'Thư có trong chỉ mục nhưng Gmail không còn, bỏ qua');
    return { fetched, orphans };
  }

  // SPEC-3/AC-92: thư alias đã gửi (cờ sent_by_alias, From là alias theo RZ-45) nằm ở Sent nhưng vẫn góp tên "tôi" vào dòng Inbox
  // của hội thoại đó; không cần hỏi Google vì người gửi đã biết là alias.
  private async sentReplies(aliasId: string, threadIds: string[]): Promise<Map<string, SentReply[]>> {
    const { rows } = await this.pool.query<{ thread_id: string; id: string; internal_date: string }>(
      `SELECT m.thread_id, m.id, m.internal_date
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND s.view = 'active' AND s.sent_by_alias AND m.thread_id = ANY($2::text[])`,
      [aliasId, threadIds],
    );
    const byThread = new Map<string, SentReply[]>();
    for (const row of rows) {
      byThread.set(row.thread_id, [...(byThread.get(row.thread_id) ?? []), { id: row.id, internalDate: Number(row.internal_date) }]);
    }
    return byThread;
  }
}
