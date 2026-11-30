import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { type ApiFailure, type ConversionStep, type SelectableHubs, getJob, isJobDone, listSelectableHubs, previewConversion, startConversion } from '../api';
import { usePolling } from '../usePolling';
import { DeleteOldAccountDialog } from './DeleteOldAccountDialog';
import './conversions.css';

type Preview = { steps: ConversionStep[]; ok: boolean } | 'failed' | null;

const describeStep = (step: ConversionStep) => {
  const { step: name, ...rest } = step;
  return `${name}: ${Object.values(rest).flat().join(' → ')}`;
};

// convert-to-alias.service.ts ghi lỗi job dạng "<bước>: <lỗi>".
const failedStep = (error: string | null) => (error !== null && error.includes(': ') ? error.slice(0, error.indexOf(': ')) : null);

// SPEC-6/R-20, R-25: job không trả địa chỉ, hub và tên hiển thị; giữ ở trình duyệt theo mã job để tải lại ?job= vẫn "Chạy lại" được.
type JobForm = { address: string; hubId: string; displayName: string };
const jobKey = (id: string) => `conversion-job:${id}`;
const readJobForm = (id: string): JobForm | null => {
  try {
    return JSON.parse(sessionStorage.getItem(jobKey(id)) ?? 'null') as JobForm | null;
  } catch {
    return null;
  }
};

// PLAN-7/TK-24, SPEC-6/R-20, R-25: chuyển hộp thư nhân viên thành alias; mã job giữ ở ?job=, mật khẩu chỉ trong bộ nhớ (PLAN-7/DM-06).
export function ConversionsPage() {
  const strings = useStrings();
  const text = strings.admin.conversions;
  const [searchParams, setSearchParams] = useSearchParams();
  const jobId = searchParams.get('job');
  const [hubs, setHubs] = useState<SelectableHubs>();
  const [saved] = useState(() => (jobId === null ? null : readJobForm(jobId)));
  const [address, setAddress] = useState(saved?.address ?? '');
  const [hubId, setHubId] = useState(saved?.hubId ?? '');
  const [displayName, setDisplayName] = useState(saved?.displayName ?? '');
  const [password, setPassword] = useState('');
  const [preview, setPreview] = useState<Preview>(null);
  const [accept, setAccept] = useState(false);
  const [pending, setPending] = useState(false);
  const [runFailed, setRunFailed] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    listSelectableHubs().then(
      (loaded) => {
        setHubs(loaded);
        // Chỉ có một hub thì chọn sẵn (báo cáo kiểm thử UI1); đã có lựa chọn lưu theo job thì giữ nguyên.
        if (loaded.items.length === 1) setHubId((current) => (current === '' ? loaded.items[0]!.id : current));
      },
      () => setHubs({ items: [], default_hub_id: null }),
    );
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
      setDeleted(false);
      sessionStorage.setItem(jobKey(job_id), JSON.stringify({ address: input.employee_address, hubId: input.target_hub_id, displayName: input.display_name }));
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
    setDeleted(false);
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
      <form className="admin-card conversions-form" onSubmit={(event) => event.preventDefault()}>
        <label>
          {text.employeeAddress}
          <input type="text" name="employee_address" value={address} onChange={(event) => editTarget(setAddress)(event.target.value)} />
        </label>
        <label>
          {text.targetHub}
          <select name="target_hub_id" value={hubId} disabled={noHub} onChange={(event) => editTarget(setHubId)(event.target.value)}>
            {/* SPEC-6/R-20, UI-60: không có hub chọn được thì ô chọn ghi "Không có hub nào còn chỗ.". */}
            {noHub ? (
              <option value="">{text.noHub}</option>
            ) : (
              <option value="" disabled>
                {text.chooseHub}
              </option>
            )}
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
        <section className="admin-card conversions-panel">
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
        <section className="admin-card conversions-panel" aria-live="polite">
          {polling.failure === 'stopped' && <ErrorBanner message={strings.admin.common.progressFailed} retryLabel={strings.admin.common.retry} onRetry={polling.retry} />}
          {polling.failure === 'not_found' && <ErrorBanner message={strings.admin.common.runNotFound} />}
          {job !== null && !isJobDone(job) && <p>{strings.admin.upgrades.running}</p>}
          {job !== null && isJobDone(job) && item?.result !== 'error' && (
            <>
              <p>{text.done}</p>
              {job.calendar_files_not_copied === true && <p>{text.notCopied}</p>}
              {/* SPEC-6/R-21: xóa xong thì hiện "Đã xóa tài khoản cũ." và không còn nút xóa. */}
              {deleted ? (
                <p>{text.deleteOld.done}</p>
              ) : (
                <Button className="conversions-delete-old" onClick={() => setDeleteOpen(true)}>
                  {text.deleteOld.open}
                </Button>
              )}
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
      {deleteOpen && jobId !== null && (
        <DeleteOldAccountDialog
          jobId={jobId}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => {
            setDeleteOpen(false);
            setDeleted(true);
          }}
        />
      )}
    </main>
  );
}
