import { useState } from 'react';
import { useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Skeleton } from '../../ui/Skeleton';
import { checkDelegation, type DelegationResult } from '../api';

type State = { status: 'idle' | 'running' | 'failed' } | { status: 'done'; results: DelegationResult[] };

// SPEC-6/R-18: kiểm delegation theo yêu cầu (DSN-1/API-58); kết quả chỉ giữ trong trang nên mất khi rời trang.
export function DelegationCheck() {
  const strings = useStrings();
  const text = strings.admin.hubs.delegation;
  const [state, setState] = useState<State>({ status: 'idle' });

  const run = async () => {
    setState({ status: 'running' });
    try {
      const { results } = await checkDelegation();
      setState({ status: 'done', results });
    } catch {
      setState({ status: 'failed' });
    }
  };

  return (
    <section aria-label={text.check} className="hubs-list">
      <Button onClick={() => void run()} disabled={state.status === 'running'}>
        {text.check}
      </Button>
      {/* Báo cáo kiểm thử UI5/A8: chữ "Đang kiểm tra…" kèm khung chờ, kiểm mất khoảng 10 giây. */}
      {state.status === 'running' && (
        <>
          <p role="status" className="hubs-checking">
            {text.checking}
          </p>
          <Skeleton label={strings.loadingSession} />
        </>
      )}
      {state.status === 'failed' && <ErrorBanner message={text.failed} retryLabel={strings.admin.hubs.retry} onRetry={() => void run()} />}
      {state.status === 'done' && state.results.length === 0 && <EmptyState message={text.empty} />}
      {state.status === 'done' && state.results.length > 0 && (
        <>
          <p>{text.summary(state.results.filter((result) => result.ok).length, state.results.length)}</p>
          {/* PLAN-7/TK-39, SPEC-6/R-28: bảng kết quả trong thẻ surface để thẻ cuộn ngang ở 768 tới 999px (AC-165). */}
          <div className="admin-card hubs-delegation-card">
            <table className="hubs-table">
              <thead>
                <tr>
                  <th>{text.columns.subject}</th>
                  <th>{text.columns.scope}</th>
                  <th>{text.columns.result}</th>
                  <th>{text.columns.explanation}</th>
                </tr>
              </thead>
              <tbody>
                {state.results.map((result, index) => (
                  <tr key={index}>
                    <td data-label={text.columns.subject}>{result.subject}</td>
                    <td data-label={text.columns.scope}>{result.scope}</td>
                    <td data-label={text.columns.result}>
                      {/* SPEC-6/R-18: huy hiệu lỗi màu danger #b91c1c. */}
                      <span className="hub-badge" style={result.ok ? undefined : { color: 'var(--danger)' }}>
                        {result.ok ? text.results.passed : text.results.failed}
                      </span>
                    </td>
                    <td data-label={text.columns.explanation}>{result.explanation ?? text.noExplanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
