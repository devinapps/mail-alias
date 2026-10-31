import { useEffect, useReducer, useRef, useState } from 'react';
import { fetchThreads } from './api';
import { loadCompanyTimezone } from './company-config';
import { initialListState, listReducer, parseThreadPage, threadListStrings } from './thread-list-state';
import { ThreadRow } from './ThreadRow';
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

  const spamNotice = view === 'spam' && <p>{threadListStrings.spamNotice}</p>;

  if (state.status === 'loading' || (state.status === 'ready' && timeZone === undefined)) {
    return (
      <section>
        {spamNotice}
        <p>{threadListStrings.loading}</p>
      </section>
    );
  }
  if (state.status === 'error') {
    return (
      <section>
        {spamNotice}
        <div role="alert">
          <p>{threadListStrings.loadError}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            {threadListStrings.tryAgain}
          </button>
        </div>
      </section>
    );
  }
  const current = now();
  return (
    <section>
      {spamNotice}
      {state.rows.length === 0 ? (
        <p>{threadListStrings.empty}</p>
      ) : (
        <ul>
          {state.rows.map((row) => (
            <ThreadRow key={row.threadId} row={row} view={view} now={current} timeZone={timeZone ?? ''} />
          ))}
        </ul>
      )}
      {state.loadMoreFailed && (
        <div role="alert">
          <p>{threadListStrings.loadError}</p>
          {state.nextCursor !== null && (
            <button type="button" onClick={() => loadMore(state.nextCursor as string)}>
              {threadListStrings.tryAgain}
            </button>
          )}
        </div>
      )}
      {state.nextCursor !== null && !state.loadMoreFailed && (
        <button type="button" disabled={state.loadingMore} onClick={() => loadMore(state.nextCursor as string)}>
          {threadListStrings.loadMore}
        </button>
      )}
    </section>
  );
}
