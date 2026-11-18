import { useEffect, useReducer, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useStrings } from '../i18n';
import { searchMail } from './api';
import { loadCompanyTimezone } from './company-config';
import { conversationPath } from './conversation-state';
import { initialSearchState, parseSearchPage, searchErrorKind, searchReducer } from './search-state';
import { formatMailTime } from './time-format';

const systemNow = () => new Date();

// SPEC-3/AC-53, DSN-1/API-80: ô tìm, kết quả từng thư, Load more; `q` nằm trong URL (?q=) nên tải lại và nút Back giữ nguyên kết quả.
// Mỗi kết quả mở trong màn hình hội thoại, focus vào đúng thư tìm thấy.
export function SearchScreen({ now = systemNow }: { now?: () => Date }) {
  const [params] = useSearchParams();
  const t = useStrings().mailSearch;
  const q = params.get('q') ?? '';
  const [state, dispatch] = useReducer(searchReducer, initialSearchState);
  const [timeZone, setTimeZone] = useState('');
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    const mine = ++generation.current;
    // Chuỗi rỗng: không gọi API (server cũng trả danh sách trống).
    if (q.trim() === '' || q.length > t.maxLength) return;
    dispatch({ type: 'started' });
    Promise.all([searchMail(q).then(parseSearchPage), loadCompanyTimezone()]).then(
      ([page, zone]) => {
        if (generation.current !== mine) return;
        setTimeZone(zone);
        dispatch({ type: 'loaded', page });
      },
      (error: unknown) => {
        if (generation.current === mine) dispatch({ type: 'failed', kind: searchErrorKind(error) });
      },
    );
    return () => {
      generation.current++;
    };
  }, [q, attempt]);

  const loadMore = (cursor: string) => {
    const mine = generation.current;
    dispatch({ type: 'loadMoreStarted' });
    searchMail(q, cursor)
      .then(parseSearchPage)
      .then(
        (page) => generation.current === mine && dispatch({ type: 'loadMoreDone', page }),
        (error: unknown) => generation.current === mine && dispatch({ type: 'loadMoreFailed', kind: searchErrorKind(error) }),
      );
  };

  const searching = q.trim() !== '' && q.length <= t.maxLength;
  const current = now();
  return (
    <section>
      {/* SPEC-5/R-12: không có form tìm thứ hai; từ khóa đến từ ô "Tìm thư" của khung (?q=). Quá 200 ký tự thì báo, không gọi API. */}
      <h2>{q.trim() === '' ? t.title : t.resultsFor(q)}</h2>
      {q.length > t.maxLength && <p role="alert">{t.tooLong}</p>}
      {searching && state.status === 'loading' && <p>{t.loading}</p>}
      {searching && state.status === 'error' && (
        <div role="alert">
          <p>{t.errors[state.kind]}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            {t.tryAgain}
          </button>
        </div>
      )}
      {searching && state.status === 'ready' && (
        <>
          {state.rows.length === 0 ? (
            <p>{t.empty}</p>
          ) : (
            <ul className="thread-list-rows">
              {state.rows.map((row) => (
                // Báo cáo kiểm thử U4: cùng kiểu dòng với danh sách thư (không có nút thao tác vì kết quả tìm là từng thư).
                <li key={row.id} className="thread-row thread-row-search">
                  <span data-testid="from" className="thread-row-senders">
                    {row.from}
                  </span>
                  <span className="thread-row-line">
                    <Link className="thread-row-subject" to={conversationPath(row.threadId, row.id)}>
                      {row.subject}
                    </Link>
                    <span className="thread-row-snippet">{' – '}</span>
                    <span data-testid="snippet" className="thread-row-snippet">
                      {row.snippet}
                    </span>
                  </span>
                  <time className="thread-row-time" dateTime={new Date(row.internalDate).toISOString()}>
                    {formatMailTime(new Date(row.internalDate).toISOString(), current, timeZone)}
                  </time>
                </li>
              ))}
            </ul>
          )}
          {state.loadMoreError !== null && (
            <div role="alert">
              <p>{t.errors[state.loadMoreError]}</p>
              {state.nextCursor !== null && (
                <button type="button" onClick={() => loadMore(state.nextCursor as string)}>
                  {t.tryAgain}
                </button>
              )}
            </div>
          )}
          {state.nextCursor !== null && state.loadMoreError === null && (
            <button type="button" disabled={state.loadingMore} onClick={() => loadMore(state.nextCursor as string)}>
              {t.loadMore}
            </button>
          )}
        </>
      )}
    </section>
  );
}
