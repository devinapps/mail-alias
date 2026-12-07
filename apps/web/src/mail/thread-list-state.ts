import { liveStrings } from '../i18n';

// Trạng thái và kiểu dữ liệu của màn hình danh sách hội thoại (DSN-1/API-60, SPEC-3/R-07).
// Chữ giao diện ở i18n (PLAN-6/TK-25), đọc theo ngôn ngữ đang chọn.
export const threadListStrings = liveStrings((s) => s.threadList);

export interface ThreadRowData {
  threadId: string;
  // DSN-1/API-60: mili-giây từ epoch, như API trả (thread-list.repository.ts).
  internalDate: number;
  subject: string;
  snippet: string;
  // `address`: địa chỉ người gửi để chọn tông avatar (SPEC-5/R-03); API hiện chưa trả (xem báo cáo TK-43), không có thì dùng tên.
  senders: { name: string; isSelf: boolean; address?: string }[];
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
  | {
      status: 'ready';
      rows: ThreadRowData[];
      nextCursor: string | null;
      loadingMore: boolean;
      loadMoreFailed: boolean;
      // SPEC-5/R-19: đang làm mới (bấm hay tự động); lần làm mới bấm tay gần nhất lỗi.
      refreshing: boolean;
      refreshFailed: boolean;
    };

// SPEC-5/R-19: làm mới do bấm "Làm mới"/"Try again" (button) hay do đồng hồ, tab hiện lại (timer).
export type RefreshTrigger = 'button' | 'timer';

export type ListAction =
  | { type: 'retry' }
  | { type: 'loaded'; page: ThreadPage }
  | { type: 'failed' }
  | { type: 'loadMoreStarted' }
  | { type: 'loadMoreDone'; page: ThreadPage }
  | { type: 'loadMoreFailed' }
  | { type: 'refreshStarted' }
  | { type: 'refreshDone'; rows: ThreadRowData[]; nextCursor: string | null }
  | { type: 'refreshFailed'; trigger: RefreshTrigger };

export const initialListState: ListState = { status: 'loading' };

// SPEC-3/R-07, DSN-1/RZ-51: newSince lên đầu; bản trùng theo threadId chỉ còn bản đầu tiên gặp (bản mới nhất của newSince thắng bản cũ).
export function mergePage(rows: ThreadRowData[], page: ThreadPage): ThreadRowData[] {
  const seen = new Set<string>();
  return [...(page.newSince ?? []), ...rows, ...page.threads].filter((row) => !seen.has(row.threadId) && seen.add(row.threadId));
}

// SPEC-5/R-19: tải lại đủ số dòng đang hiện (trang đầu rồi các trang sau tới khi đủ hay hết), để không mất hội thoại ở chỗ nối.
export async function reloadRows(fetchPage: (cursor?: string) => Promise<ThreadPage>, target: number): Promise<{ rows: ThreadRowData[]; nextCursor: string | null }> {
  let page = await fetchPage();
  let rows = mergePage([], page);
  while (rows.length < target && page.nextCursor !== null) {
    page = await fetchPage(page.nextCursor);
    rows = mergePage(rows, page);
  }
  return { rows, nextCursor: page.nextCursor };
}

export function listReducer(state: ListState, action: ListAction): ListState {
  switch (action.type) {
    case 'retry':
      return initialListState;
    case 'loaded':
      return { status: 'ready', rows: action.page.threads, nextCursor: action.page.nextCursor, loadingMore: false, loadMoreFailed: false, refreshing: false, refreshFailed: false };
    case 'failed':
      return { status: 'error' };
    case 'loadMoreStarted':
      return state.status === 'ready' ? { ...state, loadingMore: true, loadMoreFailed: false } : state;
    case 'loadMoreDone':
      return state.status === 'ready'
        ? { ...state, rows: mergePage(state.rows, action.page), nextCursor: action.page.nextCursor, loadingMore: false, loadMoreFailed: false }
        : state;
    case 'loadMoreFailed':
      return state.status === 'ready' ? { ...state, loadingMore: false, loadMoreFailed: true } : state;
    case 'refreshStarted':
      return state.status === 'ready' ? { ...state, refreshing: true } : state;
    // SPEC-5/X-11..X-14, X-19, X-20, X-23: thay dòng, giữ banner tải thêm nếu đang có.
    case 'refreshDone':
      return state.status === 'ready' ? { ...state, rows: action.rows, nextCursor: action.nextCursor, refreshing: false, refreshFailed: false } : state;
    // SPEC-5/X-15..X-18, X-21, X-24, X-25: tự làm mới lỗi thì im lặng; bấm tay lỗi thì banner.
    case 'refreshFailed':
      return state.status === 'ready' ? { ...state, refreshing: false, refreshFailed: state.refreshFailed || action.trigger === 'button' } : state;
  }
}
