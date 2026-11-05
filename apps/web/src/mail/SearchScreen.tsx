import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { strings } from '../i18n/vi';
import { searchMail } from './api';
import { loadCompanyTimezone } from './company-config';
import { conversationPath } from './conversation-state';
import { initialSearchState, parseSearchPage, searchErrorKind, searchReducer } from './search-state';
import { formatMailTime } from './time-format';

const t = strings.mailSearch;
const systemNow = () => new Date();

// SPEC-3/AC-53, DSN-1/API-80: ô tìm, kết quả từng thư, Load more; `q` nằm trong URL (?q=) nên tải lại và nút Back giữ nguyên kết quả.
// Mỗi kết quả mở trong màn hình hội thoại, focus vào đúng thư tìm thấy.
export function SearchScreen({ now = systemNow }: { now?: () => Date }) {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const [text, setText] = useState(q);
  const [tooLong, setTooLong] = useState(false);
  const [state, dispatch] = useReducer(searchReducer, initialSearchState);
  const [timeZone, setTimeZone] = useState('');
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);

  useEffect(() => setText(q), [q]);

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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    // Quá 200 ký tự: báo ngay, không gửi (server trả 400).
    setTooLong(trimmed.length > t.maxLength);
    if (trimmed.length > t.maxLength) return;
    if (trimmed === q) setAttempt((n) => n + 1);
    else setParams(trimmed === '' ? {} : { q: trimmed });
  };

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
      <h2>{t.title}</h2>
      <form role="search" onSubmit={submit}>
        <label>
          {t.label} <input type="search" value={text} onChange={(event) => setText(event.target.value)} />
        </label>{' '}
        <button type="submit">{t.submit}</button>
      </form>
      {tooLong && <p role="alert">{t.tooLong}</p>}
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
            <ul>
              {state.rows.map((row) => (
                <li key={row.id}>
                  <span data-testid="from">{row.from}</span> <Link to={conversationPath(row.threadId, row.id)}>{row.subject}</Link>{' '}
                  <span data-testid="snippet">{row.snippet}</span>{' '}
                  <time dateTime={new Date(row.internalDate).toISOString()}>{formatMailTime(new Date(row.internalDate).toISOString(), current, timeZone)}</time>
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
