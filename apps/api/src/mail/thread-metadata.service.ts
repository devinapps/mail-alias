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

const logger = createLogger().child({ component: 'mail' });

export interface IndexedRows {
  threads: ThreadIndexRow[];
  newSince?: ThreadIndexRow[];
}

export interface EnrichedRows {
  threads: ThreadRow[];
  newSince?: ThreadRow[];
}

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
    const fetched = await this.fetchMetadata(hub, [...new Set(rows.flatMap((row) => row.messageIds))]);
    const replies = view === 'inbox' ? await this.sentReplies(aliasId, [...new Set(rows.map((row) => row.threadId))]) : new Map<string, SentReply[]>();
    const build = (row: ThreadIndexRow): ThreadRow => buildThreadRow(row, fetched, replies.get(row.threadId) ?? [], alias);
    return { threads: page.threads.map(build), ...(page.newSince ? { newSince: page.newSince.map(build) } : {}) };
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

  private async fetchMetadata(hub: string, ids: string[]): Promise<Map<string, GmailMessage>> {
    const fetched = new Map<string, GmailMessage>();
    try {
      for (const item of await this.client!.batchGetMetadata({ flow: GOOGLE_FLOW.hub, mailbox: hub }, ids, METADATA_HEADERS)) {
        if ('error' in item) throw item.error;
        fetched.set(item.id, item.message);
      }
    } catch (error) {
      logger.warn({ err: error }, 'Lệnh batch metadata của danh sách hội thoại thất bại');
      throw unavailable();
    }
    return fetched;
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
