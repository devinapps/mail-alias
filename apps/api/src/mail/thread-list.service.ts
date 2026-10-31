import { Inject, Injectable, Optional } from '@nestjs/common';
import { AccountRepository } from '../accounts/account.repository';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { Session } from '../common/guards/session.guard';
import { requireAliasAddress } from './mail-alias';
import type { MailView } from './mail-view';
import { type ThreadIndexRow, ThreadListRepository } from './thread-list.repository';
import { ThreadMetadataService } from './thread-metadata.service';
import { rowForView, type ThreadRow } from './thread-row';

// Truy vấn danh sách dựng ở server (SPEC-3/R-03): alias lấy từ phiên và view đã qua enum, không có gì khác từ trình duyệt ngoài cursor mờ.
export interface ThreadListQuery {
  aliasId: string;
  // Địa chỉ đã normalizeAddress, đã kiểm không rỗng.
  alias: string;
  view: MailView;
  cursor?: string;
}

// Trang trả về cho trình duyệt: dòng chỉ mục (TK-10) hoặc dòng đã đủ tiêu đề, snippet, người gửi (TK-11, ThreadRow). `newSince` chỉ có ở
// Load more (DSN-1/RZ-51).
export interface ThreadPage {
  threads: unknown[];
  nextCursor: string | null;
  newSince?: unknown[];
}

// Nguồn danh sách: trả dòng chỉ mục (ThreadIndexRow); ThreadMetadataService bổ sung tiêu đề, snippet, người gửi. Chưa có nguồn thì trang rỗng.
export interface ThreadListSource {
  page(query: ThreadListQuery): Promise<ThreadPage>;
}
export const THREAD_LIST_SOURCE = Symbol('THREAD_LIST_SOURCE');

// Cursor gửi trình duyệt: cursor keyset của repository cùng `listed_at`, thời điểm (ms) trang đầu được tải (DSN-1/RZ-51). Mờ với trình duyệt.
interface ListCursor {
  c: string;
  l: number;
}

// `l` nằm trong cursor nên trình duyệt sửa được: kẹp vào [now - 24 giờ, now] để l là 0, số âm hay tương lai không biến `newSince` thành quét cả view
// (mỗi trang một truy vấn GROUP BY toàn alias rồi gửi mọi id thư lên Gmail dùng chung hub). Tab mở lâu hơn 24 giờ chỉ thấy hội thoại mới của 24 giờ gần nhất.
const MAX_LISTED_AGE_MS = 24 * 60 * 60 * 1000;
// Trần cứng của `newSince`: tối đa 100 hội thoại mới nhất mỗi lần Load more, dù cửa sổ 24 giờ có nhiều hơn (hộp thư bận).
export const MAX_NEW_SINCE = 100;

// `c` là cursor keyset của repository (base64url của JSON nhỏ): chỉ nhận ký tự base64url và độ dài có trần, phần còn lại do repository kiểm.
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const MAX_KEYSET_CURSOR_LENGTH = 512;

const encodeListCursor = (cursor: ListCursor): string => Buffer.from(JSON.stringify(cursor)).toString('base64url');

function decodeListCursor(cursor: string): ListCursor {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new AppError(ErrorCode.BAD_REQUEST, 400);
  }
  const { c, l } = (typeof value === 'object' && value !== null ? value : {}) as { c?: unknown; l?: unknown };
  if (typeof c !== 'string' || c.length > MAX_KEYSET_CURSOR_LENGTH || !BASE64URL.test(c) || typeof l !== 'number' || !Number.isSafeInteger(l)) throw new AppError(ErrorCode.BAD_REQUEST, 400);
  return { c, l };
}

// Nguồn từ chỉ mục (TK-10): hội thoại của alias theo view, keyset theo (internalDate, thread_id). TK-11 thêm `listed_at` vào cursor
// và `newSince` vào Load more (SPEC-3/R-07, DSN-1/RZ-51); tiêu đề, snippet, người gửi do ThreadMetadataService bổ sung.
@Injectable()
export class IndexedThreadListSource implements ThreadListSource {
  constructor(private readonly repository: ThreadListRepository) {}

  async page(query: ThreadListQuery): Promise<ThreadPage> {
    if (query.cursor === undefined) {
      const first = await this.repository.page(query.aliasId, query.view);
      return { threads: first.threads, nextCursor: first.nextCursor === null ? null : encodeListCursor({ c: first.nextCursor, l: Date.now() }) };
    }
    const { c, l } = decodeListCursor(query.cursor);
    const now = Date.now();
    const listedAt = Math.min(Math.max(l, now - MAX_LISTED_AGE_MS), now);
    const next = await this.repository.page(query.aliasId, query.view, c);
    return {
      threads: next.threads,
      nextCursor: next.nextCursor === null ? null : encodeListCursor({ c: next.nextCursor, l }),
      newSince: await this.newSince(query, listedAt),
    };
  }

  // Hội thoại có thư với internalDate > listed_at, mới nhất trước: đọc từ đầu danh sách tới khi gặp hội thoại không mới hơn mốc hoặc đủ MAX_NEW_SINCE.
  private async newSince({ aliasId, view }: ThreadListQuery, listedAt: number): Promise<ThreadIndexRow[]> {
    const found: ThreadIndexRow[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await this.repository.page(aliasId, view, cursor);
      for (const row of page.threads) {
        if (row.internalDate <= listedAt) return found;
        found.push(row);
        if (found.length >= MAX_NEW_SINCE) return found;
      }
      if (page.nextCursor === null) return found;
      cursor = page.nextCursor;
    }
  }
}

@Injectable()
export class ThreadListService {
  constructor(
    private readonly accounts: AccountRepository,
    @Optional() @Inject(THREAD_LIST_SOURCE) private readonly source?: ThreadListSource,
    // Chưa có thì trang giữ dạng dòng chỉ mục (TK-10): module nào cung cấp client Gmail cũng cung cấp dịch vụ này.
    @Optional() private readonly metadata?: ThreadMetadataService,
  ) {}

  async list(session: Session, view: MailView, cursor?: string): Promise<ThreadPage> {
    // SPEC-3/R-03: địa chỉ alias đọc từ tài khoản của phiên ở mỗi request, không từ query hay body; rỗng thì lỗi trước khi nguồn gọi Google.
    const account = await this.accounts.findById(session.accountId);
    const alias = requireAliasAddress(account?.address);
    const query: ThreadListQuery = { aliasId: session.accountId, alias, view, ...(cursor === undefined ? {} : { cursor }) };
    const page = this.source ? await this.source.page(query) : { threads: [], nextCursor: null };
    if (!this.metadata) return page;
    // Hợp đồng của ThreadListSource: dòng chỉ mục.
    const rows = await this.metadata.enrich(session.accountId, alias, view, { threads: page.threads as ThreadIndexRow[], ...(page.newSince ? { newSince: page.newSince as ThreadIndexRow[] } : {}) });
    // SPEC-3/R-08: hình dạng dòng theo view (Sent hiện "To:", không dấu chưa đọc).
    const shape = (row: ThreadRow): ThreadRow => rowForView(row, view);
    return { threads: rows.threads.map(shape), ...(rows.newSince ? { newSince: rows.newSince.map(shape) } : {}), nextCursor: page.nextCursor };
  }
}
