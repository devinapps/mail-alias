import { Inject, Injectable, Optional } from '@nestjs/common';
import { AccountRepository } from '../accounts/account.repository';
import type { Session } from '../common/guards/session.guard';
import { requireAliasAddress } from './mail-alias';
import type { MailView } from './mail-view';
import { ThreadListRepository } from './thread-list.repository';

// Truy vấn danh sách dựng ở server (SPEC-3/R-03): alias lấy từ phiên và view đã qua enum, không có gì khác từ trình duyệt ngoài cursor mờ.
export interface ThreadListQuery {
  aliasId: string;
  // Địa chỉ đã normalizeAddress, đã kiểm không rỗng.
  alias: string;
  view: MailView;
  cursor?: string;
}

// Trang trả về cho trình duyệt; TK-10 và TK-11 định hình dòng hội thoại.
export interface ThreadPage {
  threads: unknown[];
  nextCursor: string | null;
}

// Nguồn danh sách (chỉ mục + Gmail) do TK-10 và TK-11 cung cấp; chưa có thì trang rỗng.
export interface ThreadListSource {
  page(query: ThreadListQuery): Promise<ThreadPage>;
}
export const THREAD_LIST_SOURCE = Symbol('THREAD_LIST_SOURCE');

// Nguồn từ chỉ mục (TK-10): hội thoại của alias theo view, keyset theo (internalDate, thread_id). TK-11 bổ sung tiêu đề, snippet
// và người gửi từ Gmail lên các dòng này.
@Injectable()
export class IndexedThreadListSource implements ThreadListSource {
  constructor(private readonly repository: ThreadListRepository) {}

  page(query: ThreadListQuery): Promise<ThreadPage> {
    return this.repository.page(query.aliasId, query.view, query.cursor);
  }
}

@Injectable()
export class ThreadListService {
  constructor(
    private readonly accounts: AccountRepository,
    @Optional() @Inject(THREAD_LIST_SOURCE) private readonly source?: ThreadListSource,
  ) {}

  async list(session: Session, view: MailView, cursor?: string): Promise<ThreadPage> {
    // SPEC-3/R-03: địa chỉ alias đọc từ tài khoản của phiên ở mỗi request, không từ query hay body; rỗng thì lỗi trước khi nguồn gọi Google.
    const account = await this.accounts.findById(session.accountId);
    const alias = requireAliasAddress(account?.address);
    const query: ThreadListQuery = { aliasId: session.accountId, alias, view, ...(cursor === undefined ? {} : { cursor }) };
    return this.source ? this.source.page(query) : { threads: [], nextCursor: null };
  }
}
