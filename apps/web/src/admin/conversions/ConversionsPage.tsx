import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { type ApiFailure, type ConversionStep, type SelectableHubs, getJob, isJobDone, listSelectableHubs, previewConversion, startConversion } from '../api';
import { usePolling } from '../usePolling';
import './conversions.css';

type Preview = { steps: ConversionStep[]; ok: boolean } | 'failed' | null;

const describeStep = (step: ConversionStep) => {
  const { step: name, ...rest } = step;
  return `${name}: ${Object.values(rest).flat().join(' → ')}`;
};

// convert-to-alias.service.ts ghi lỗi job dạng "<bước>: <lỗi>".
const failedStep = (error: string | null) => (error !== null && error.includes(': ') ? error.slice(0, error.indexOf(': ')) : null);

// PLAN-7/TK-24, SPEC-6/R-20, R-25: chuyển hộp thư nhân viên thành alias; mã job giữ ở ?job=, mật khẩu chỉ trong bộ nhớ (PLAN-7/DM-06).
export function ConversionsPage() {
  const strings = useStrings();
  const text = strings.admin.conversions;
  const [searchParams, setSearchParams] = useSearchParams();
  const jobId = searchParams.get('job');
  const [hubs, setHubs] = useState<SelectableHubs>();
  const [address, setAddress] = useState('');
  const [hubId, setHubId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [preview, setPreview] = useState<Preview>(null);
  const [accept, setAccept] = useState(false);
  const [pending, setPending] = useState(false);
  const [runFailed, setRunFailed] = useState(false);

  useEffect(() => {
    listSelectableHubs().then(setHubs, () => setHubs({ items: [], default_hub_id: null }));
  }, []);

  const fetcher = useCallback(() => getJob(jobId!), [jobId]);
  const polling = usePolling(jobId === null ? null : fetcher, 2000, isJobDone);
  const job = polling.data;
  const item = job?.items[0];

  // SPEC-6/R-20: "Xem trước" khóa khi địa chỉ trống hoặc chưa chọn hub đích (X-38).
  const canPreview = address.trim() !== '' && hubId !== '' && !pending;
  // SPEC-6/R-20: "Chạy chuyển đổi" chỉ mở khi xem trước đạt và đủ bốn ô.
  const canRun = preview !== null && preview !== 'failed' && preview.ok && displayName !== '' && password !== '' && canPreview;

  const onPreview = async () => {
    setPending(true);
    try {
      setPreview(await previewConversion({ employee_address: address.trim(), target_hub_id: hubId }));
    } catch (failure) {
      if ((failure as ApiFailure).status !== 401) setPreview('failed');
    } finally {
      setPending(false);
    }
  };

  const start = async (input: Parameters<typeof startConversion>[0]) => {
    setPending(true);
    setRunFailed(false);
    try {
      const { job_id } = await startConversion(input);
      setAccept(false);
      setSearchParams({ job: job_id });
    } catch (failure) {
      if ((failure as ApiFailure).status !== 401) setRunFailed(true);
    } finally {
      setPending(false);
    }
  };

  const onRun = () => void start({ employee_address: address.trim(), target_hub_id: hubId, display_name: displayName, password });
  // SPEC-6/R-20: chạy lại không cần mật khẩu; ô chấp nhận bỏ bật thì gửi kèm đúng các thư đã liệt kê.
  const onRunAgain = () =>
    void start({
      employee_address: address.trim(),
      target_hub_id: hubId,
      display_name: displayName,
      ...(accept && item !== undefined ? { accepted_message_ids: item.uncopied } : {}),
    });

  // SPEC-6/R-20, R-25: "Chuyển hộp thư khác" làm trống form và bỏ ?job=.
  const onAnother = () => {
    setAddress('');
    setHubId('');
    setDisplayName('');
    setPassword('');
    setPreview(null);
    setAccept(false);
    setRunFailed(false);
    setSearchParams({});
  };

  // SPEC-6/R-20 (X-43, X-49): sửa ô địa chỉ hay hub thì về nhập.
  const editTarget = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPreview(null);
  };

  const noHub = hubs !== undefined && hubs.items.length === 0;
  const step = failedStep(item?.error ?? null);

  return (
    <main className="conversions-page">
      <h1>{strings.admin.conversionsLink}</h1>
      <form className="conversions-form" onSubmit={(event) => event.preventDefault()}>
        <label>
          {text.employeeAddress}
          <input type="text" name="employee_address" value={address} onChange={(event) => editTarget(setAddress)(event.target.value)} />
        </label>
        <label>
          {text.targetHub}
          <select name="target_hub_id" value={hubId} disabled={noHub} onChange={(event) => editTarget(setHubId)(event.target.value)}>
            {/* SPEC-6/R-20, UI-60: không có hub chọn được thì ô chọn ghi "Không có hub nào còn chỗ.". */}
            {noHub ? <option value="">{text.noHub}</option> : <option value="" />}
            {hubs?.items.map((hub) => (
              <option key={hub.id} value={hub.id}>
                {strings.admin.accounts.create.hubOption(hub.address, hub.load, hub.capacity)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {text.displayName}
          <input type="text" name="display_name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
        </label>
        <label>
          {text.password}
          <input type="password" name="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <div className="conversions-actions">
          <Button disabled={!canPreview} onClick={() => void onPreview()}>
            {text.preview}
          </Button>
          <Button variant="primary" disabled={!canRun} onClick={onRun}>
            {text.run}
          </Button>
        </div>
      </form>

      {preview === 'failed' && <ErrorBanner message={text.previewFailed} retryLabel={strings.admin.common.retry} onRetry={() => void onPreview()} />}
      {preview !== null && preview !== 'failed' && (
        <section className="conversions-panel">
          <ol aria-label={text.preview}>
            {preview.steps.map((entry, index) => (
              <li key={index}>{describeStep(entry)}</li>
            ))}
          </ol>
          <p>{preview.ok ? text.ready : text.notReady}</p>
        </section>
      )}
      {runFailed && <ErrorBanner message={strings.admin.common.unexpected} />}

      {jobId !== null && (
        <section className="conversions-panel" aria-live="polite">
          {polling.failure === 'stopped' && <ErrorBanner message={strings.admin.common.progressFailed} retryLabel={strings.admin.common.retry} onRetry={polling.retry} />}
          {polling.failure === 'not_found' && <ErrorBanner message={strings.admin.common.runNotFound} />}
          {job !== null && !isJobDone(job) && <p>{strings.admin.upgrades.running}</p>}
          {job !== null && isJobDone(job) && item?.result !== 'error' && (
            <>
              <p>{text.done}</p>
              {job.calendar_files_not_copied === true && <p>{text.notCopied}</p>}
              {/* SPEC-6/R-21: hộp thoại của nút này thuộc PLAN-7/TK-25. */}
              <Button className="conversions-delete-old">{text.deleteOld.open}</Button>
            </>
          )}
          {job !== null && isJobDone(job) && item?.result === 'error' && (
            <>
              {step !== null && <p>{text.stoppedAt(step)}</p>}
              <p className="conversions-error">{item.error}</p>
              {item.uncopied.length > 0 && (
                <>
                  <p>{text.messagesNotCopied}</p>
                  <ul aria-label={text.messagesNotCopied}>
                    {item.uncopied.map((id) => (
                      <li key={id}>{id}</li>
                    ))}
                  </ul>
                  <label className="conversions-accept">
                    <input type="checkbox" checked={accept} onChange={(event) => setAccept(event.target.checked)} />
                    {text.acceptDrop}
                  </label>
                </>
              )}
              <Button variant="primary" disabled={pending} onClick={onRunAgain}>
                {text.runAgain}
              </Button>
            </>
          )}
          {job !== null && isJobDone(job) && <Button onClick={onAnother}>{text.another}</Button>}
        </section>
      )}
    </main>
  );
}
