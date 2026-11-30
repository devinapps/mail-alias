import { Fragment, useEffect, useRef, useState } from 'react';
import { useStrings } from '../../i18n';
import { loadCompanyTimezone } from '../../mail/company-config';
import { formatMailTime } from '../../mail/time-format';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { Skeleton } from '../../ui/Skeleton';
import { acknowledgeReconciliation, getReconciliation, runReconciliation, type ApiFailure, type ReconciliationItem, type ReconciliationReport } from '../api';
import './reconciliation.css';

type Status = 'loading' | 'failed' | 'ready';
// Kết quả "Đánh dấu đã xem" theo id dòng: đã xem, đã xác nhận trước đó, hay lỗi.
type AckState = 'done' | 'already' | 'failed';

const typeKey = (kind: ReconciliationItem['kind']) => (kind === 'stored_load_mismatch' ? 'load_mismatch' : kind);

// PLAN-7/TK-28, SPEC-6/R-23: báo cáo đối soát gần nhất theo hub; năm trạng thái skeleton, chưa có lượt, rỗng, lỗi, báo cáo.
export function ReconciliationPage() {
  const strings = useStrings();
  const text = strings.admin.reconciliation;
  const [status, setStatus] = useState<Status>('loading');
  const [report, setReport] = useState<ReconciliationReport>();
  const [timeZone, setTimeZone] = useState('');
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState(false);
  const [acks, setAcks] = useState<Record<string, AckState>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const runLock = useRef(false);

  const load = async () => {
    setStatus('loading');
    setAcks({});
    try {
      const [next, zone] = await Promise.all([getReconciliation(), loadCompanyTimezone()]);
      setReport(next);
      setTimeZone(zone);
      setStatus('ready');
    } catch (failure) {
      // 401: apiFetch đã xóa phiên và route guard đưa về đăng nhập.
      if ((failure as ApiFailure).status !== 401) setStatus('failed');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  // SPEC-6/R-23, R-25: khóa khi đang chạy, bấm hai lần chỉ một lời gọi; xong thì tải lại báo cáo.
  const run = async () => {
    if (runLock.current) return;
    runLock.current = true;
    setRunning(true);
    setRunError(false);
    try {
      await runReconciliation();
      void load();
    } catch (failure) {
      if ((failure as ApiFailure).status !== 401) setRunError(true);
    } finally {
      runLock.current = false;
      setRunning(false);
    }
  };

  // SPEC-6/R-23: chỉ đổi dòng đó, không đổi trạng thái trang; ALREADY_ACKNOWLEDGED vẫn là "Đã xem" kèm dòng nhỏ.
  const acknowledge = async (id: string) => {
    if (pending.has(id)) return;
    setPending((current) => new Set(current).add(id));
    let result: AckState;
    try {
      await acknowledgeReconciliation(id);
      result = 'done';
    } catch (failure) {
      result = (failure as ApiFailure).code === 'ALREADY_ACKNOWLEDGED' ? 'already' : 'failed';
    }
    setAcks((current) => ({ ...current, [id]: result }));
    setPending((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  };

  const hubs = report?.hubs.filter((hub) => hub.items.length > 0) ?? [];

  return (
    <main className="reconciliation-page">
      <h1>{strings.admin.reconciliationLink}</h1>
      {/* SPEC-6/R-23: "Chạy đối soát" ở mọi trạng thái trừ đang tải. */}
      {status !== 'loading' && (
        <div className="reconciliation-actions">
          <Button variant="primary" disabled={running} onClick={() => void run()}>
            {text.run}
          </Button>
          {runError && (
            <p role="alert" className="reconciliation-error">
              {strings.admin.common.unexpected}
            </p>
          )}
        </div>
      )}
      <p className="reconciliation-note">{text.note}</p>
      <div className="reconciliation-list">
        {status === 'loading' && (
          <div className="admin-card">
            <Skeleton label={strings.loadingSession} />
          </div>
        )}
        {status === 'failed' && <ErrorBanner message={text.failed} retryLabel={strings.admin.common.retry} onRetry={() => void load()} />}
        {status === 'ready' && report?.run_id === null && (
          <div className="admin-card">
            <EmptyState message={text.neverRun} />
          </div>
        )}
        {status === 'ready' && report !== undefined && report.run_id !== null && (
          <>
            {report.started_at !== null && (
              <p className="reconciliation-ran">{text.ranAt(formatMailTime(report.started_at, new Date(), timeZone))}</p>
            )}
            {hubs.length === 0 && (
              <div className="admin-card">
                <EmptyState message={text.empty} />
              </div>
            )}
            {hubs.map((hub) => (
              <section key={hub.hub_id} className="admin-card reconciliation-hub" aria-labelledby={`hub-${hub.hub_id}`}>
                <h2 id={`hub-${hub.hub_id}`}>{hub.address}</h2>
                <table className="reconciliation-table">
                  <thead>
                    <tr>
                      <th>{text.columns.type}</th>
                      <th>{text.columns.address}</th>
                      <th>{text.columns.appValue}</th>
                      <th>{text.columns.googleValue}</th>
                      <td />
                    </tr>
                  </thead>
                  <tbody>
                    {hub.items.map((item) => {
                      const ack = acks[item.id];
                      const seen = item.acknowledged_at !== null || ack === 'done' || ack === 'already';
                      return (
                        <tr key={item.id}>
                          <td data-label={text.columns.type}>{text.types[typeKey(item.kind)] ?? item.kind}</td>
                          <td data-label={text.columns.address}>{item.address ?? ''}</td>
                          <td data-label={text.columns.appValue}>{item.app_value ?? ''}</td>
                          <td data-label={text.columns.googleValue}>{item.google_value ?? ''}</td>
                          <td>
                            {seen ? (
                              <Fragment>
                                <span className="reconciliation-seen">{text.acknowledged}</span>
                                {ack === 'already' && <small className="reconciliation-hint">{text.alreadyAcknowledged}</small>}
                              </Fragment>
                            ) : (
                              <Fragment>
                                <Button disabled={pending.has(item.id)} onClick={() => void acknowledge(item.id)}>
                                  {text.acknowledge}
                                </Button>
                                {ack === 'failed' && (
                                  <small role="alert" className="reconciliation-error">
                                    {strings.admin.common.unexpected}
                                  </small>
                                )}
                              </Fragment>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </section>
            ))}
          </>
        )}
      </div>
    </main>
  );
}
