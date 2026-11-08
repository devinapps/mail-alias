import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import { readFailure } from '../api';
import '../accounts/dialogs.css';

type Props = { jobId: string; onClose: () => void; onDeleted: () => void };

const send = (jobId: string, body: object) =>
  apiFetch(`/api/admin/conversions/${encodeURIComponent(jobId)}/delete-old-account`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

// PLAN-7/TK-25, SPEC-6/R-21: mở hộp thoại thì gửi yêu cầu xóa chưa kèm xác nhận; server trả 400 kèm câu hộp thoại (DSN-1/API-51, không ghi audit).
export function DeleteOldAccountDialog({ jobId, onClose, onDeleted }: Props) {
  const strings = useStrings();
  const text = strings.admin.conversions.deleteOld;
  const [lines, setLines] = useState<string[] | 'failed' | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<'notSafe' | 'unexpected' | null>(null);

  useEffect(() => {
    let live = true;
    void send(jobId, {}).then(async (response) => {
      const failure = await readFailure(response);
      const confirmText = (failure.details as { confirm_text?: unknown } | undefined)?.confirm_text;
      // SPEC-6/R-21: hiện nguyên văn câu server trả, mỗi dòng một đoạn.
      if (live) setLines(failure.status === 400 && typeof confirmText === 'string' ? confirmText.split('\n') : 'failed');
    }, () => live && setLines('failed'));
    return () => {
      live = false;
    };
  }, [jobId]);

  // SPEC-6/R-21: chỉ "Xóa" mới gửi lại kèm xác nhận cảnh báo file.
  const confirm = async () => {
    setPending(true);
    setError(null);
    try {
      const response = await send(jobId, { confirm_file_ownership_warning: true });
      if (response.ok) return onDeleted();
      const failure = await readFailure(response);
      if (failure.status !== 401) setError(failure.code === 'CONVERT_OLD_ACCOUNT_NOT_SAFE' ? 'notSafe' : 'unexpected');
    } catch {
      setError('unexpected');
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-label={text.open} className="dialog-box">
        {lines === 'failed' && <ErrorBanner message={strings.admin.common.unexpected} />}
        {Array.isArray(lines) && lines.map((line, index) => <p key={index}>{line}</p>)}
        {/* SPEC-6/R-21: server từ chối vì chưa an toàn thì hộp thoại vẫn mở với dòng lỗi (#b91c1c). */}
        {error !== null && <p className="conversions-error">{error === 'notSafe' ? text.notSafe : strings.admin.common.unexpected}</p>}
        <div className="conversions-actions">
          <Button className="conversions-delete-old" disabled={!Array.isArray(lines) || pending} onClick={() => void confirm()}>
            {text.confirm}
          </Button>
          <Button onClick={onClose} disabled={pending}>
            {text.cancel}
          </Button>
        </div>
      </div>
    </div>
  );
}
