import { useEffect, useReducer, useRef, useState } from 'react';
import { fetchThreads } from './api';
import { loadCompanyTimezone } from './company-config';
import { initialListState, listReducer, parseThreadPage, threadListStrings } from './thread-list-state';
import { useThreadActions } from './thread-actions-state';
import { ThreadRow } from './ThreadRow';
import { UndoBar } from './UndoBar';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { ErrorBanner } from '../ui/ErrorBanner';
import { Skeleton } from '../ui/Skeleton';
import './thread-list.css';
import type { MailView } from './view-route';

interface ThreadListScreenProps {
  view: MailView;
  // Đồng hồ được truyền vào để test cố định "bây giờ"; mặc định là giờ máy.
  now?: () => Date;
}

const systemNow = () => new Date();

// SPEC-3/R-07, R-18, DSN-1/RZ-51, RZ-62: danh sách hội thoại của một view; Load more nối sau hội thoại cuối và đưa newSince lên đầu.
export function ThreadListScreen({ view, now = systemNow }: ThreadListScreenProps) {
  const [state, dispatch] = useReducer(listReducer, initialListState);
  const [timeZone, setTimeZone] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // SPEC-3/R-17: hội thoại vừa chuyển đi khỏi view này; Undo thành công thì dòng trở lại đúng chỗ cũ.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const actions = useThreadActions(view, {
    onMoved: (threadId) => setRemoved((set) => new Set(set).add(threadId)),
    onUndone: (threadId) =>
      setRemoved((set) => {
        const next = new Set(set);
        next.delete(threadId);
        return next;
      }),
  });
  // Tăng mỗi khi đổi view hoặc tải lại, để kết quả của view cũ đến muộn bị bỏ.
  const generation = useRef(0);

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
      {actions.error !== undefined && <p role="alert">{actions.error}</p>}
      {actions.undo !== null && <UndoBar key={actions.undo.token} busy={actions.busy} onUndo={actions.undoLast} onExpire={actions.dismissUndo} />}
      {rows.length === 0 ? (
        <EmptyState message={threadListStrings.emptyByView[view]} />
      ) : (
        <ul className="thread-list-rows">
          {rows.map((row) => (
            <ThreadRow key={row.threadId} row={row} view={view} now={current} timeZone={timeZone ?? ''} busy={actions.busy} onAction={actions.perform} />
          ))}
        </ul>
      )}
      {/* SPEC-5/R-02, R-08, SPEC-3/R-09: lỗi Load more giữ các dòng đã tải; banner có Thử lại thay chỗ nút Load more. */}
      {state.loadMoreFailed &&
        (state.nextCursor !== null ? (
          <ErrorBanner message={threadListStrings.loadError} retryLabel={threadListStrings.tryAgain} onRetry={() => loadMore(state.nextCursor as string)} />
        ) : (
          <ErrorBanner message={threadListStrings.loadError} />
        ))}
      {state.nextCursor !== null && !state.loadMoreFailed && (
        <Button className="thread-list-more" disabled={state.loadingMore} onClick={() => loadMore(state.nextCursor as string)}>
          {threadListStrings.loadMore}
        </Button>
      )}
    </section>
  );
}
