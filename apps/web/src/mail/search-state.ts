import { MailApiError } from './api';

// Trạng thái và kiểu dữ liệu của màn hình tìm (DSN-1/API-80, SPEC-3/AC-53).
export interface SearchHit {
  id: string;
  threadId: string;
  // Mili-giây từ epoch, như API tìm kiếm trả (search.service.ts).
  internalDate: number;
  subject: string;
  snippet: string;
  from: string;
}

export interface SearchPage {
  results: SearchHit[];
  nextCursor: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const isHit = (value: unknown): value is SearchHit =>
  isRecord(value) &&
  ['id', 'threadId', 'subject', 'snippet', 'from'].every((key) => typeof value[key] === 'string') &&
  typeof value.internalDate === 'number' &&
  Number.isFinite(value.internalDate);

// Sai hình dạng thì ném để màn hình hiện lỗi chứ không hiện kết quả rỗng.
export function parseSearchPage(body: unknown): SearchPage {
  if (!isRecord(body) || !Array.isArray(body.results) || !body.results.every(isHit)) throw new Error('Phản hồi tìm thư sai hình dạng');
  if (body.nextCursor !== null && typeof body.nextCursor !== 'string') throw new Error('Phản hồi tìm thư sai nextCursor');
  return { results: body.results, nextCursor: body.nextCursor };
}

export type SearchErrorKind = 'badRequest' | 'unavailable' | 'unexpected';

export function searchErrorKind(error: unknown): SearchErrorKind {
  if (error instanceof MailApiError && error.status === 400) return 'badRequest';
  if (error instanceof MailApiError && error.status === 503) return 'unavailable';
  return 'unexpected';
}

export type SearchState =
  | { status: 'loading' }
  | { status: 'error'; kind: SearchErrorKind }
  | { status: 'ready'; rows: SearchHit[]; nextCursor: string | null; loadingMore: boolean; loadMoreError: SearchErrorKind | null };

export type SearchAction =
  | { type: 'started' }
  | { type: 'loaded'; page: SearchPage }
  | { type: 'failed'; kind: SearchErrorKind }
  | { type: 'loadMoreStarted' }
  | { type: 'loadMoreDone'; page: SearchPage }
  | { type: 'loadMoreFailed'; kind: SearchErrorKind };

export const initialSearchState: SearchState = { status: 'loading' };

export function searchReducer(state: SearchState, action: SearchAction): SearchState {
  switch (action.type) {
    case 'started':
      return initialSearchState;
    case 'loaded':
      return { status: 'ready', rows: action.page.results, nextCursor: action.page.nextCursor, loadingMore: false, loadMoreError: null };
    case 'failed':
      return { status: 'error', kind: action.kind };
    case 'loadMoreStarted':
      return state.status === 'ready' ? { ...state, loadingMore: true, loadMoreError: null } : state;
    case 'loadMoreDone':
      return state.status === 'ready'
        ? { status: 'ready', rows: [...state.rows, ...action.page.results], nextCursor: action.page.nextCursor, loadingMore: false, loadMoreError: null }
        : state;
    case 'loadMoreFailed':
      return state.status === 'ready' ? { ...state, loadingMore: false, loadMoreError: action.kind } : state;
  }
}
