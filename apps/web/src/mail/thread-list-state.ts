import type { MailView } from './view-route';

// Trạng thái và kiểu dữ liệu của màn hình danh sách hội thoại (DSN-1/API-60, SPEC-3/R-07).
// Chuỗi giao diện nằm ở đây vì apps/web/src/i18n/vi.ts nằm ngoài Files của TK-18; "Load more" và "Try again" là nguyên văn SPEC-3 chỉ định.
export const threadListStrings = {
  // SPEC-3/R-18, DSN-1/RZ-62: view Spam báo thư tự xóa sau 30 ngày.
  spamNotice: 'Thư trong Spam sẽ tự động bị xóa sau 30 ngày.',
  loading: 'Đang tải…',
  // SPEC-3/R-09: lỗi Google tạm thời không được hiện thành danh sách rỗng.
  loadError: 'Chưa tải được danh sách thư. Google đang tạm thời gặp lỗi.',
  tryAgain: 'Try again',
  loadMore: 'Load more',
  // PLAN-6/DEC-02, SPEC-5/R-02: câu giải thích khi view rỗng, mỗi view một câu (Claude viết, owner xem lại khi duyệt giao diện).
  emptyByView: {
    inbox: 'Hộp thư đến trống. Thư mới gửi tới alias của bạn sẽ hiện ở đây.',
    sent: 'Bạn chưa gửi thư nào.',
    spam: 'Không có thư rác.',
    trash: 'Thùng rác trống. Thư đã xóa được giữ 30 ngày.',
    imported: 'Chưa có thư nào được nhập vào.',
  } satisfies Record<MailView, string>,
  unread: 'Chưa đọc',
  to: 'To:',
} as const;

export interface ThreadRowData {
  threadId: string;
  // DSN-1/API-60: mili-giây từ epoch, như API trả (thread-list.repository.ts).
  internalDate: number;
  subject: string;
  snippet: string;
  senders: { name: string; isSelf: boolean }[];
  moreSenders: number;
  messageCount: number;
  unread: boolean;
  recipients?: string[];
  moreRecipients?: number;
}

export interface ThreadPage {
  threads: ThreadRowData[];
  nextCursor: string | null;
  newSince?: ThreadRowData[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function isRow(value: unknown): value is ThreadRowData {
  if (!isRecord(value)) return false;
  return (
    typeof value.threadId === 'string' &&
    typeof value.internalDate === 'number' &&
    Number.isFinite(value.internalDate) &&
    typeof value.subject === 'string' &&
    typeof value.snippet === 'string' &&
    Array.isArray(value.senders) &&
    value.senders.every((s) => isRecord(s) && typeof s.name === 'string') &&
    typeof value.moreSenders === 'number' &&
    typeof value.messageCount === 'number' &&
    typeof value.unread === 'boolean' &&
    (value.recipients === undefined || (Array.isArray(value.recipients) && value.recipients.every((r) => typeof r === 'string'))) &&
    (value.moreRecipients === undefined || typeof value.moreRecipients === 'number')
  );
}

// fetchThreads trả JSON nguyên vẹn (unknown); sai hình dạng thì ném để màn hình hiện lỗi chứ không hiện danh sách rỗng.
export function parseThreadPage(body: unknown): ThreadPage {
  if (!isRecord(body) || !Array.isArray(body.threads) || !body.threads.every(isRow)) throw new Error('Phản hồi danh sách thư sai hình dạng');
  if (body.nextCursor !== null && typeof body.nextCursor !== 'string') throw new Error('Phản hồi danh sách thư sai nextCursor');
  if (body.newSince !== undefined && !(Array.isArray(body.newSince) && body.newSince.every(isRow))) throw new Error('Phản hồi danh sách thư sai newSince');
  return { threads: body.threads, nextCursor: body.nextCursor, ...(body.newSince !== undefined && { newSince: body.newSince }) };
}

export type ListState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; rows: ThreadRowData[]; nextCursor: string | null; loadingMore: boolean; loadMoreFailed: boolean };

export type ListAction =
  | { type: 'retry' }
  | { type: 'loaded'; page: ThreadPage }
  | { type: 'failed' }
  | { type: 'loadMoreStarted' }
  | { type: 'loadMoreDone'; page: ThreadPage }
  | { type: 'loadMoreFailed' };

export const initialListState: ListState = { status: 'loading' };

// SPEC-3/R-07, DSN-1/RZ-51: newSince lên đầu; bản trùng theo threadId chỉ còn bản đầu tiên gặp (bản mới nhất của newSince thắng bản cũ).
function mergePage(rows: ThreadRowData[], page: ThreadPage): ThreadRowData[] {
  const seen = new Set<string>();
  return [...(page.newSince ?? []), ...rows, ...page.threads].filter((row) => !seen.has(row.threadId) && seen.add(row.threadId));
}

export function listReducer(state: ListState, action: ListAction): ListState {
  switch (action.type) {
    case 'retry':
      return initialListState;
    case 'loaded':
      return { status: 'ready', rows: action.page.threads, nextCursor: action.page.nextCursor, loadingMore: false, loadMoreFailed: false };
    case 'failed':
      return { status: 'error' };
    case 'loadMoreStarted':
      return state.status === 'ready' ? { ...state, loadingMore: true, loadMoreFailed: false } : state;
    case 'loadMoreDone':
      return state.status === 'ready'
        ? { status: 'ready', rows: mergePage(state.rows, action.page), nextCursor: action.page.nextCursor, loadingMore: false, loadMoreFailed: false }
        : state;
    case 'loadMoreFailed':
      return state.status === 'ready' ? { ...state, loadingMore: false, loadMoreFailed: true } : state;
  }
}
