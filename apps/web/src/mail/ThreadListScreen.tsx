import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { fetchThreads } from './api';
import { loadCompanyTimezone } from './company-config';
import { initialListState, listReducer, parseThreadPage, reloadRows, threadListStrings, type RefreshTrigger } from './thread-list-state';
import { useThreadActions } from './thread-actions-state';
import { ThreadRow } from './ThreadRow';
import { UndoBar } from './UndoBar';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Skeleton } from '../ui/Skeleton';
import './thread-list.css';
import type { MailView } from './view-route';

// Thao tác trên hội thoại (xóa, Undo, Restore...) mà MailLayout dùng chung cho danh sách và khung đọc.
export type SharedThreadActions = { actions: ReturnType<typeof useThreadActions>; removed: ReadonlySet<string> };

interface ThreadListScreenProps {
  view: MailView;
  // SPEC-5/R-01, R-23: hội thoại đang mở ở khung đọc; dòng của nó (nếu có trong các trang đã tải) được chọn.
  selectedThreadId?: string;
  // SPEC-5/R-23, SPEC-3/R-16: tăng thì làm mới tại chỗ (không skeleton, giữ các trang Load more đã tải), để dòng vừa đọc hay vừa Mark unread cập nhật dấu chưa đọc.
  refreshSignal?: number;
  // MailLayout giữ thao tác và danh sách hội thoại đã chuyển đi để Undo sau khi xóa từ khung đọc hiện ở danh sách (SPEC-5/R-01, ASM-11); không có thì màn hình tự giữ.
  shared?: SharedThreadActions;
  // Đồng hồ được truyền vào để test cố định "bây giờ"; mặc định là giờ máy.
  now?: () => Date;
}

const systemNow = () => new Date();

// SPEC-5/R-19: tự làm mới mỗi 5 phút khi danh sách và tab đang hiện.
const AUTO_REFRESH_MS = 5 * 60_000;

// SPEC-3/R-07, R-18, DSN-1/RZ-51, RZ-62: danh sách hội thoại của một view; Load more nối sau hội thoại cuối và đưa newSince lên đầu.
export function ThreadListScreen({ view, selectedThreadId, refreshSignal = 0, shared, now = systemNow }: ThreadListScreenProps) {
  const [state, dispatch] = useReducer(listReducer, initialListState);
  const [timeZone, setTimeZone] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // SPEC-3/R-17: hội thoại vừa chuyển đi khỏi view này; Undo thành công thì dòng trở lại đúng chỗ cũ.
  const [ownRemoved, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const own = useThreadActions(view, {
    onMoved: (threadId) => setRemoved((set) => new Set(set).add(threadId)),
    onUndone: (threadId) =>
      setRemoved((set) => {
        const next = new Set(set);
        next.delete(threadId);
        return next;
      }),
  });
  const actions = shared?.actions ?? own;
  const removed = shared?.removed ?? ownRemoved;
  // Tăng mỗi khi đổi view hoặc tải lại, để kết quả của view cũ đến muộn bị bỏ.
  const generation = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // SPEC-5/R-19: mỗi lúc một lần làm mới; tải lại đủ số dòng đang hiện; đồng hồ đếm lại sau mỗi lần xong (ASM-04).
  const refresh = useCallback(
    (trigger: RefreshTrigger) => {
      const current = stateRef.current;
      if (current.status !== 'ready' || current.refreshing) return;
      clearTimeout(timer.current);
      const mine = generation.current;
      dispatch({ type: 'refreshStarted' });
      reloadRows((cursor) => fetchThreads(view, cursor).then(parseThreadPage), current.rows.length).then(
        ({ rows, nextCursor }) => generation.current === mine && dispatch({ type: 'refreshDone', rows, nextCursor }),
        () => generation.current === mine && dispatch({ type: 'refreshFailed', trigger }),
      );
    },
    [view],
  );
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const ready = state.status === 'ready';
  const refreshing = ready && state.refreshing;
  useEffect(() => {
    if (!ready || refreshing) return;
    const schedule = () => {
      clearTimeout(timer.current);
      if (document.visibilityState !== 'hidden') timer.current = setTimeout(() => refreshRef.current('timer'), AUTO_REFRESH_MS);
    };
    const onVisibility = () => (document.visibilityState === 'hidden' ? clearTimeout(timer.current) : refreshRef.current('timer'));
    schedule();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ready, refreshing, view, attempt]);

  // SPEC-5/R-23: tín hiệu làm mới đến lúc đang làm mới hay chưa tải xong thì chờ, rồi làm mới sau (kết quả đang bay có thể cũ hơn thao tác vừa xong).
  const seenSignal = useRef(refreshSignal);
  const pendingRefresh = useRef(false);
  useEffect(() => {
    if (refreshSignal !== seenSignal.current) {
      seenSignal.current = refreshSignal;
      pendingRefresh.current = true;
    }
    if (pendingRefresh.current && ready && !refreshing) {
      pendingRefresh.current = false;
      refreshRef.current('timer');
    }
  }, [refreshSignal, ready, refreshing]);

  useEffect(() => {
    const mine = ++generation.current;
    dispatch({ type: 'retry' });
    // Tải danh sách cùng múi giờ công ty; loadCompanyTimezone không bao giờ từ chối (lỗi thì dùng múi giờ mặc định).
    Promise.all([fetchThreads(view).then(parseThreadPage), loadCompanyTimezone()]).then(
      ([page, zone]) => {
        if (generation.current !== mine) return;
        setTimeZone(zone);
        dispatch({ type: 'loaded', page });
      },
      () => {
        if (generation.current === mine) dispatch({ type: 'failed' });
      },
    );
    return () => {
      generation.current++;
    };
  }, [view, attempt]);

  const loadMore = (cursor: string) => {
    const mine = generation.current;
    dispatch({ type: 'loadMoreStarted' });
    fetchThreads(view, cursor)
      .then(parseThreadPage)
      .then(
        (page) => generation.current === mine && dispatch({ type: 'loadMoreDone', page }),
        () => generation.current === mine && dispatch({ type: 'loadMoreFailed' }),
      );
  };

  const spamNotice = view === 'spam' && <p className="thread-list-notice">{threadListStrings.spamNotice}</p>;

  if (state.status === 'loading' || (state.status === 'ready' && timeZone === undefined)) {
    return (
      <section className="thread-list">
        {spamNotice}
        <Skeleton label={threadListStrings.loading} />
      </section>
    );
  }
  if (state.status === 'error') {
    return (
      <section className="thread-list">
        {spamNotice}
        <ErrorBanner message={threadListStrings.loadError} retryLabel={threadListStrings.tryAgain} onRetry={() => setAttempt((n) => n + 1)} />
      </section>
    );
  }
  const current = now();
  const rows = state.rows.filter((row) => !removed.has(row.threadId));
  return (
    <section className="thread-list">
      {spamNotice}
      <div className="thread-list-toolbar">
        <Button className="thread-list-refresh" disabled={state.refreshing} onClick={() => refresh('button')}>
          {threadListStrings.refresh}
        </Button>
      </div>
      {state.refreshFailed && <ErrorBanner message={threadListStrings.loadError} retryLabel={threadListStrings.tryAgain} onRetry={() => refresh('button')} />}
      {/* Đang đọc thì lỗi thao tác hiện ở khung đọc (cùng thao tác dùng chung), không hiện hai lần. */}
      {actions.error !== undefined && selectedThreadId === undefined && <p role="alert">{actions.error}</p>}
      {actions.undo !== null && <UndoBar key={actions.undo.token} busy={actions.busy} onUndo={actions.undoLast} onExpire={actions.dismissUndo} />}
      {rows.length === 0 ? (
        <div className="thread-list-empty">
          {/* SPEC-5/R-02 (SRC-158#L68): hình minh họa phong bì, trang trí nên ẩn với trình đọc màn hình. */}
          <svg className="thread-list-empty-art" viewBox="0 0 96 72" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
            <rect x="8" y="14" width="80" height="48" rx="8" />
            <path d="M10 18 48 42 86 18" strokeLinecap="round" />
          </svg>
          <EmptyState message={threadListStrings.emptyByView[view]} />
        </div>
      ) : (
        <ul className="thread-list-rows">
          {rows.map((row) => (
            <ThreadRow key={row.threadId} row={row} view={view} now={current} timeZone={timeZone ?? ''} busy={actions.busy} selected={row.threadId === selectedThreadId} onAction={actions.perform} />
          ))}
        </ul>
      )}
      {/* SPEC-5/R-02, R-08, SPEC-3/R-09: lỗi Load more giữ các dòng đã tải; banner có Thử lại thay chỗ nút Load more. */}
      {!state.refreshFailed &&
        state.loadMoreFailed &&
        (state.nextCursor !== null ? (
          <ErrorBanner message={threadListStrings.loadError} retryLabel={threadListStrings.tryAgain} onRetry={() => loadMore(state.nextCursor as string)} />
        ) : (
          <ErrorBanner message={threadListStrings.loadError} />
        ))}
      {state.nextCursor !== null && !state.loadMoreFailed && !state.refreshFailed && (
        <Button className="thread-list-more" disabled={state.loadingMore} onClick={() => loadMore(state.nextCursor as string)}>
          {threadListStrings.loadMore}
        </Button>
      )}
    </section>
  );
}
