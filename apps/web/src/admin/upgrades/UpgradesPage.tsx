import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { type ApiFailure, type JobItemView, type UpgradePlanItem, getJob, isJobDone, previewUpgrades, rollbackUpgrade, startUpgrades } from '../api';
import { usePolling } from '../usePolling';
import { useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import '../accounts/dialogs.css';
import './upgrades.css';

type Rollback = 'pending' | 'done' | 'notGroup' | 'failed';

// SPEC-6/R-19, DF-05: mỗi dòng một địa chỉ, bỏ dấu cách hai đầu và dòng trống.
const parse = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

// SPEC-6/R-25, ASM-15: job chỉ trả account_id; địa chỉ của từng mục job giữ ở trình duyệt theo mã job để tải lại vẫn hiện địa chỉ.
const jobKey = (id: string) => `upgrade-job:${id}`;
const readJobAddresses = (id: string): string[] => {
  try {
    return JSON.parse(sessionStorage.getItem(jobKey(id)) ?? '[]') as string[];
  } catch {
    return [];
  }
};

const POLL_MS = 2000;

// PLAN-7/TK-23, SPEC-6/R-19: nhập, xem trước, chạy với tiến độ job, banner dừng, hoàn tác qua hộp thoại.
export function UpgradesPage() {
  const strings = useStrings();
  const text = strings.admin.upgrades;
  const common = strings.admin.common;
  const [searchParams, setSearchParams] = useSearchParams();
  const jobId = searchParams.get('job');
  const [input, setInput] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [plan, setPlan] = useState<UpgradePlanItem[] | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [runError, setRunError] = useState(false);
  const [rollbacks, setRollbacks] = useState<Record<string, Rollback>>({});
  const [confirming, setConfirming] = useState<string | null>(null);

  const addresses = parse(input);
  const fetcher = useCallback(() => getJob(jobId!), [jobId]);
  const polling = usePolling(jobId === null ? null : fetcher, POLL_MS, isJobDone);
  const job = polling.data;
  const jobAddresses = jobId === null ? [] : readJobAddresses(jobId);

  // SPEC-6/X-32, X-35, X-37, R-25: sửa danh sách thì về bước nhập và bỏ mã job khỏi địa chỉ trang.
  const edit = (value: string) => {
    setInput(value);
    setPlan(null);
    setPreviewFailed(false);
    setRunError(false);
    setRollbacks({});
    if (jobId !== null) setSearchParams({}, { replace: true });
  };

  // SPEC-6/X-27..X-30, X-36: xem trước không đổi gì; lỗi thì banner có Thử lại.
  const preview = async () => {
    if (previewing || addresses.length === 0) return;
    setPreviewing(true);
    setPreviewFailed(false);
    setRunError(false);
    setRollbacks({});
    if (jobId !== null) setSearchParams({}, { replace: true });
    try {
      setPlan((await previewUpgrades(addresses)).items);
    } catch (failure) {
      setPlan(null);
      if ((failure as ApiFailure).status !== 401) setPreviewFailed(true);
    } finally {
      setPreviewing(false);
    }
  };

  // SPEC-6/X-31: chỉ gửi các địa chỉ "Sẽ nâng cấp"; mã job vào ?job=.
  const run = async () => {
    if (plan === null || starting) return;
    const targets = plan.filter((item) => item.action === 'upgrade').map((item) => item.address);
    setStarting(true);
    setRunError(false);
    try {
      const { job_id } = await startUpgrades(targets);
      sessionStorage.setItem(jobKey(job_id), JSON.stringify(targets));
      setPlan(null);
      setRollbacks({});
      setSearchParams({ job: job_id });
    } catch (failure) {
      if ((failure as ApiFailure).status !== 401) setRunError(true);
    } finally {
      setStarting(false);
    }
  };

  const rollback = async (address: string) => {
    setConfirming(null);
    setRollbacks((current) => ({ ...current, [address]: 'pending' }));
    try {
      await rollbackUpgrade(address);
      setRollbacks((current) => ({ ...current, [address]: 'done' }));
    } catch (failure) {
      const { code } = failure as ApiFailure;
      setRollbacks((current) => ({ ...current, [address]: code === 'UPGRADE_NOT_GROUP' ? 'notGroup' : 'failed' }));
    }
  };

  const rollbackCell = (address: string) => {
    const state = rollbacks[address];
    if (state === 'done') return <span>{text.rolledBack}</span>;
    return (
      <>
        <Button onClick={() => setConfirming(address)} disabled={state === 'pending'}>
          {text.rollback}
        </Button>
        {state === 'notGroup' && <span className="upgrades-error">{text.notGroup}</span>}
        {state === 'failed' && <span className="upgrades-error">{common.unexpected}</span>}
      </>
    );
  };

  const previewLabel = (action: UpgradePlanItem['action']) =>
    ({ upgrade: text.previewLabels.willUpgrade, already_group: text.previewLabels.alreadyGroup, skipped_admin: text.previewLabels.adminLogin, not_plain_alias: text.previewLabels.notPlainAlias })[action];

  const resultCell = (item: JobItemView) => {
    if (item.result === 'done')
      return (
        <>
          <span>{text.upgraded}</span>
          {/* SPEC-6/R-19, ASM-17: làm tròn lên giây. */}
          {item.downtime_ms !== null && <span>{text.notReceiving(Math.ceil(item.downtime_ms / 1000))}</span>}
        </>
      );
    if (item.result === 'error')
      return (
        <>
          <span className="upgrades-error">{strings.admin.upgrades.failed}</span>
          {item.error !== null && <span>{item.error}</span>}
        </>
      );
    return null;
  };

  const running = jobId !== null && polling.failure === null && (job === null || !isJobDone(job));
  const stoppedAt = job !== null && isJobDone(job) ? job.items.findIndex((item) => item.result === 'error') : -1;
  const addressOf = (index: number, item: JobItemView) => jobAddresses[index] ?? item.account_id;
  const columns = (
    <thead>
      <tr>
        <th scope="col">{strings.admin.upgrades.columns.address}</th>
        <th scope="col">{strings.admin.upgrades.columns.previewResult}</th>
        <th scope="col">
          <span className="upgrades-hidden">{text.rollback}</span>
        </th>
      </tr>
    </thead>
  );

  return (
    <main className="upgrades-page">
      <h1>{strings.admin.upgradesLink}</h1>
      <div className="admin-card upgrades-form">
        <label>
          {text.addresses}
          <textarea rows={6} value={input} onChange={(event) => edit(event.target.value)} />
        </label>
        <div className="upgrades-actions">
          <Button variant="primary" onClick={() => void preview()} disabled={previewing || addresses.length === 0}>
            {text.preview}
          </Button>
          {plan !== null && (
            <Button variant="primary" onClick={() => void run()} disabled={starting || !plan.some((item) => item.action === 'upgrade')}>
              {text.run}
            </Button>
          )}
        </div>
        {runError && <p className="upgrades-error">{common.unexpected}</p>}
      </div>

      {previewFailed && <ErrorBanner message={text.previewFailed} retryLabel={common.retry} onRetry={() => void preview()} />}

      {plan !== null && (
        <div className="admin-card upgrades-card">
          <table className="upgrades-table">
            {columns}
            <tbody>
              {plan.map((item) => (
                <tr key={item.address}>
                  <td>{item.address}</td>
                  <td>{previewLabel(item.action)}</td>
                  <td>{item.action === 'already_group' && rollbackCell(item.address)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {jobId !== null && (
        <>
          {running && <p role="status">{text.running}</p>}
          {polling.failure === 'stopped' && <ErrorBanner message={common.progressFailed} retryLabel={common.retry} onRetry={polling.retry} />}
          {polling.failure === 'not_found' && <ErrorBanner message={common.runNotFound} />}
          {stoppedAt >= 0 && <ErrorBanner message={text.stopped(addressOf(stoppedAt, job!.items[stoppedAt]!))} />}
          {job !== null && job.items.length > 0 && (
            <div className="admin-card upgrades-card">
              <table className="upgrades-table">
                {columns}
                <tbody>
                  {job.items.map((item, index) => (
                    <tr key={item.account_id}>
                      <td>{addressOf(index, item)}</td>
                      <td>
                        <div className="upgrades-result">{resultCell(item)}</div>
                      </td>
                      <td>{item.result === 'done' && rollbackCell(addressOf(index, item))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {confirming !== null && (
        <div className="dialog-overlay">
          <div role="dialog" aria-modal="true" aria-labelledby="upgrade-rollback-question" className="dialog-box">
            <p id="upgrade-rollback-question">{text.rollbackConfirm(confirming)}</p>
            <div className="upgrades-actions">
              <Button variant="primary" onClick={() => void rollback(confirming)}>
                {text.rollback}
              </Button>
              <Button onClick={() => setConfirming(null)}>{strings.admin.upgrades.cancel}</Button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
