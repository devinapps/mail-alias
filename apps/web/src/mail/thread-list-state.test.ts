import { describe, expect, it } from 'vitest';
import { initialListState, listReducer, parseThreadPage, type ThreadRowData } from './thread-list-state';

const row = (threadId: string, extra: Partial<ThreadRowData> = {}): ThreadRowData => ({
  threadId,
  internalDate: Date.parse('2026-10-27T09:00:00+07:00'),
  subject: `Tiêu đề ${threadId}`,
  snippet: `Nội dung ${threadId}`,
  senders: [{ name: 'X', isSelf: false }],
  moreSenders: 0,
  messageCount: 1,
  unread: false,
  ...extra,
});
const ids = (state: ReturnType<typeof listReducer>) => (state.status === 'ready' ? state.rows.map((r) => r.threadId) : []);

describe('listReducer', () => {
  it('SPEC-3/AC-91: Load more nối ngay sau hội thoại cuối, mỗi hội thoại một lần (20, 20 rồi 5)', () => {
    const page = (from: number, count: number) => Array.from({ length: count }, (_, i) => row(`t${from + i}`));
    let state = listReducer(initialListState, { type: 'loaded', page: { threads: page(0, 20), nextCursor: 'c1' } });
    state = listReducer(state, { type: 'loadMoreStarted' });
    state = listReducer(state, { type: 'loadMoreDone', page: { threads: page(20, 20), nextCursor: 'c2', newSince: [] } });
    state = listReducer(state, { type: 'loadMoreStarted' });
    state = listReducer(state, { type: 'loadMoreDone', page: { threads: page(40, 5), nextCursor: null, newSince: [] } });
    expect(ids(state)).toEqual(Array.from({ length: 45 }, (_, i) => `t${i}`));
    expect(state.status === 'ready' && state.nextCursor).toBeNull();
  });

  it('SPEC-3/R-07: newSince lên đầu danh sách, bản trùng theo threadId chỉ còn một và là bản mới', () => {
    let state = listReducer(initialListState, { type: 'loaded', page: { threads: [row('a'), row('b'), row('c')], nextCursor: 'c1' } });
    state = listReducer(state, {
      type: 'loadMoreDone',
      page: { threads: [row('d')], nextCursor: null, newSince: [row('n1'), row('b', { subject: 'Mới hơn' })] },
    });
    expect(ids(state)).toEqual(['n1', 'b', 'a', 'c', 'd']);
    expect(state.status === 'ready' && state.rows.find((r) => r.threadId === 'b')?.subject).toBe('Mới hơn');
  });

  it('SPEC-3/R-07: hội thoại của trang mới đã có sẵn trong danh sách thì không hiện lại', () => {
    let state = listReducer(initialListState, { type: 'loaded', page: { threads: [row('a'), row('b')], nextCursor: 'c1' } });
    state = listReducer(state, { type: 'loadMoreDone', page: { threads: [row('b'), row('c')], nextCursor: null, newSince: [] } });
    expect(ids(state)).toEqual(['a', 'b', 'c']);
  });

  it('SPEC-3/R-09: lỗi trang đầu là trạng thái lỗi, không phải danh sách rỗng; thử lại về đang tải', () => {
    const failed = listReducer(initialListState, { type: 'failed' });
    expect(failed.status).toBe('error');
    expect(listReducer(failed, { type: 'retry' }).status).toBe('loading');
  });

  it('SPEC-3/R-09: lỗi Load more giữ nguyên các dòng đã có và cho thử lại', () => {
    let state = listReducer(initialListState, { type: 'loaded', page: { threads: [row('a')], nextCursor: 'c1' } });
    state = listReducer(state, { type: 'loadMoreStarted' });
    state = listReducer(state, { type: 'loadMoreFailed' });
    expect(ids(state)).toEqual(['a']);
    expect(state.status === 'ready' && state.loadMoreFailed).toBe(true);
    expect(state.status === 'ready' && state.loadingMore).toBe(false);
    state = listReducer(state, { type: 'loadMoreStarted' });
    expect(state.status === 'ready' && state.loadMoreFailed).toBe(false);
  });
});

describe('parseThreadPage', () => {
  it('nhận đúng hình dạng của API-60, newSince có thể vắng', () => {
    const page = parseThreadPage({ threads: [row('a')], nextCursor: null });
    expect(page.threads).toHaveLength(1);
    expect(page.newSince).toBeUndefined();
  });

  it('phản hồi sai hình dạng bị ném để màn hình hiện lỗi thay vì danh sách rỗng', () => {
    expect(() => parseThreadPage({})).toThrow();
    expect(() => parseThreadPage(null)).toThrow();
    expect(() => parseThreadPage({ threads: [{ threadId: 1 }], nextCursor: null })).toThrow();
    expect(() => parseThreadPage({ threads: [], nextCursor: 5 })).toThrow();
  });
});
