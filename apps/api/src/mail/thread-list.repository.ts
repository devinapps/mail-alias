import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { ID_FORMAT } from './mail-ownership.lookup';
import type { MailView } from './mail-view';

// SPEC-3/R-07: mỗi trang 20 hội thoại.
export const THREAD_PAGE_SIZE = 20;

// Một hội thoại của alias ở một view, chỉ dựng từ thư của alias ở view đó (SPEC-3/R-05).
export interface ThreadIndexRow {
  threadId: string;
  // internalDate (ms) của thư mới nhất của alias trong view: thời điểm hub nhận hoặc gửi, không phải header Date (SPEC-3/R-07).
  internalDate: number;
  // Id thư của alias trong view, mới nhất trước; số thư của dòng là độ dài mảng này.
  messageIds: string[];
  // Có thư chưa đọc theo `alias_message_state.read` của alias (SPEC-3/R-06).
  unread: boolean;
}

export interface ThreadIndexPage {
  threads: ThreadIndexRow[];
  nextCursor: string | null;
}

// DSN-1/DM-28 (dùng chung với chi tiết hội thoại để số thư ở danh sách và số thẻ khi mở luôn khớp): view active tách Inbox và Sent bằng cờ sent_by_alias của alias; ba view còn lại là giá trị enum tương ứng.
export const VIEW_FILTER: Record<MailView, string> = {
  inbox: "s.view = 'active' AND NOT s.sent_by_alias",
  sent: "s.view = 'active' AND s.sent_by_alias",
  spam: "s.view = 'spam'",
  trash: "s.view = 'trash'",
  imported: "s.view = 'imported'",
};

interface Keyset {
  internalDate: number;
  threadId: string;
}

// Cursor mờ với trình duyệt (SPEC-3/R-03): base64url của vị trí hội thoại cuối đã hiện.
function encodeCursor({ internalDate, threadId }: Keyset): string {
  return Buffer.from(JSON.stringify({ d: internalDate, t: threadId })).toString('base64url');
}

const badCursor = (): AppError => new AppError(ErrorCode.BAD_REQUEST, 400);

// Id hội thoại Gmail dài 16 ký tự hex; 128 là trần rộng. `t` do trình duyệt sửa được nên chỉ nhận dạng id (ID_FORMAT, không có byte NUL mà Postgres từ chối
// bằng lỗi 22021, thành 500 thay vì 400) và có giới hạn độ dài.
const MAX_THREAD_ID_LENGTH = 128;

function decodeCursor(cursor: string): Keyset {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw badCursor();
  }
  const { d, t } = (typeof value === 'object' && value !== null ? value : {}) as { d?: unknown; t?: unknown };
  if (typeof d !== 'number' || !Number.isSafeInteger(d) || typeof t !== 'string' || t.length > MAX_THREAD_ID_LENGTH || !ID_FORMAT.test(t)) throw badCursor();
  return { internalDate: d, threadId: t };
}

interface GroupRow {
  thread_id: string;
  last_date: string;
  message_ids: string[];
  unread: boolean;
}

// DSN-1/RZ-51, CMP-06: truy vấn chỉ mục. Hub lấy từ tài khoản alias, không từ trình duyệt.
@Injectable()
export class ThreadListRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  // Hội thoại của alias ở view, nhóm theo thread, mới nhất (max internalDate) trước rồi thread id (khớp chỉ mục
  // message_index (hub_id, internal_date DESC, thread_id)); keyset (internalDate, thread_id) nên mọi trang trừ trang cuối
  // có đúng 20 hội thoại của alias dù hub có thư của alias cùng hub xen kẽ, và Load more tiếp ngay sau hội thoại cuối, không trùng, không sót.
  async page(aliasId: string, view: MailView, cursor?: string): Promise<ThreadIndexPage> {
    const params: unknown[] = [aliasId];
    // SPEC-3/R-07, AC-90: Inbox gồm hội thoại có ít nhất một thư đến (active, không phải của alias), nhưng thư alias đã gửi trong đó vẫn tính vào
    // ngày mới nhất, nên trả lời đẩy hội thoại lên đầu; danh sách thư và số thư vẫn chỉ đếm thư đến (theo VIEW_FILTER.inbox).
    const where = view === 'inbox' ? "s.view = 'active'" : VIEW_FILTER[view];
    const own = view === 'inbox' ? 'NOT s.sent_by_alias' : 'true';
    const conditions = view === 'inbox' ? ['bool_or(NOT s.sent_by_alias)'] : [];
    if (cursor !== undefined) {
      const after = decodeCursor(cursor);
      params.push(after.internalDate, after.threadId);
      conditions.push('(max(m.internal_date) < $2 OR (max(m.internal_date) = $2 AND m.thread_id > $3))');
    }
    const having = conditions.length > 0 ? `HAVING ${conditions.join(' AND ')}` : '';
    params.push(THREAD_PAGE_SIZE + 1);
    const { rows } = await this.pool.query<GroupRow>(
      `SELECT m.thread_id,
              max(m.internal_date) AS last_date,
              array_agg(m.id ORDER BY m.internal_date DESC, m.id DESC) FILTER (WHERE ${own}) AS message_ids,
              bool_or(NOT s.read) AS unread
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND ${where}
        GROUP BY m.thread_id
        ${having}
        ORDER BY last_date DESC, m.thread_id
        LIMIT $${params.length}`,
      params,
    );
    // Lấy dư một hội thoại để biết còn trang sau không: đúng 20 hội thoại thì không có Load more (SPEC-3/AC-15).
    const threads = rows.slice(0, THREAD_PAGE_SIZE).map(
      (row): ThreadIndexRow => ({
        threadId: row.thread_id,
        internalDate: Number(row.last_date),
        messageIds: row.message_ids,
        unread: row.unread,
      }),
    );
    const last = threads.at(-1);
    return {
      threads,
      nextCursor: rows.length > THREAD_PAGE_SIZE && last ? encodeCursor({ internalDate: last.internalDate, threadId: last.threadId }) : null,
    };
  }
}
