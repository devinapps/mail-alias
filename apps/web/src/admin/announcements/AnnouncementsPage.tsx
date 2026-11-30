import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { type ApiFailure, askAnnouncement, getAnnouncement, isAnnouncementDone, sendAnnouncement } from '../api';
import { usePolling } from '../usePolling';
import { useStrings } from '../../i18n';
import { usePreferences } from '../../ui/preferences';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import '../accounts/dialogs.css';
import './announcements.css';

const POLL_MS = 2000;

type ErrorKey = 'subjectEmpty' | 'bodyEmpty' | 'subjectLineBreak' | 'noRecipients' | 'inProgress' | 'linkedMailboxUnusable';

// SPEC-6/R-22: phân biệt lỗi theo mã, không theo mã trạng thái HTTP; mã khác thì UI-55.
const ERROR_BY_CODE: Record<string, ErrorKey> = {
  ANNOUNCEMENT_SUBJECT_EMPTY: 'subjectEmpty',
  ANNOUNCEMENT_BODY_EMPTY: 'bodyEmpty',
  ANNOUNCEMENT_SUBJECT_LINE_BREAK: 'subjectLineBreak',
  ANNOUNCEMENT_NO_RECIPIENTS: 'noRecipients',
  ANNOUNCEMENT_IN_PROGRESS: 'inProgress',
  LINKED_MAILBOX_UNUSABLE: 'linkedMailboxUnusable',
};

// SPEC-6/R-25: GET đợt gửi không trả tiêu đề và nội dung; lưu theo mã đợt để tải lại vẫn gửi lại được.
const draftKey = (id: string) => `announcement:${id}`;
const readDraft = (id: string | null): { subject: string; body: string } => {
  try {
    if (id !== null) return { subject: '', body: '', ...(JSON.parse(sessionStorage.getItem(draftKey(id)) ?? '{}') as object) };
  } catch {
    // sessionStorage không dùng được hay dữ liệu hỏng: bắt đầu trống.
  }
  return { subject: '', body: '' };
};

// PLAN-7/TK-26, SPEC-6/R-22, R-25: soạn, hỏi N, hộp thoại xác nhận, tiến độ và kết quả của đợt gửi.
export function AnnouncementsPage() {
  const strings = useStrings();
  const { lang } = usePreferences();
  const text = strings.admin.announcements;
  const common = strings.admin.common;
  const [searchParams, setSearchParams] = useSearchParams();
  const announcementId = searchParams.get('announcement');
  const [subject, setSubject] = useState(() => readDraft(announcementId).subject);
  const [body, setBody] = useState(() => readDraft(announcementId).body);
  const [asking, setAsking] = useState(false);
  const [dialog, setDialog] = useState<{ n: number; prompt: string; retryOf?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ErrorKey | 'unexpected' | null>(null);

  const fetcher = useCallback(() => getAnnouncement(announcementId!), [announcementId]);
  const polling = usePolling(announcementId === null ? null : fetcher, POLL_MS, isAnnouncementDone);
  const status = polling.data;

  const reject = (failure: unknown) => {
    const { status: http, code } = failure as ApiFailure;
    // SPEC-6/R-25: 401 kết thúc phiên qua sessionStore, không hiện dòng lỗi.
    if (http === 401) return;
    setError((code !== undefined && ERROR_BY_CODE[code]) || 'unexpected');
    // SPEC-6/R-22: server từ chối (kể cả lần gửi lại) thì về soạn, giữ nội dung đã nhập.
    if (announcementId !== null) setSearchParams({}, { replace: true });
  };

  // SPEC-6/X-50..X-52, DM-07, DM-08: gửi tiêu đề và nội dung nguyên văn; không tự chặn rỗng.
  // SPEC-6/R-22, X-56: gửi lại hỏi N kèm retry_of là đợt đang xem; server chỉ đếm alias lỗi còn bật.
  const ask = async (retryOf?: string) => {
    if (asking) return;
    setAsking(true);
    setError(null);
    try {
      const input = retryOf === undefined ? { subject, body } : { subject, body, retry_of: retryOf };
      setDialog({ ...(await askAnnouncement(input)), retryOf });
    } catch (failure) {
      reject(failure);
    } finally {
      setAsking(false);
    }
  };

  // SPEC-6/R-22, X-54, X-58: mỗi lần xác nhận đúng một đợt; bị từ chối thì về soạn, giữ nội dung.
  const confirm = async () => {
    if (sending) return;
    setSending(true);
    try {
      const retryOf = dialog?.retryOf;
      const { announcement_id } = await sendAnnouncement(retryOf === undefined ? { subject, body } : { subject, body, retry_of: retryOf });
      try {
        sessionStorage.setItem(draftKey(announcement_id), JSON.stringify({ subject, body }));
      } catch {
        // SPEC-6/R-25: không lưu được thì chỉ mất khả năng gửi lại sau khi tải lại.
      }
      setDialog(null);
      setSearchParams({ announcement: announcement_id });
    } catch (failure) {
      setDialog(null);
      reject(failure);
    } finally {
      setSending(false);
    }
  };

  // SPEC-6/X-57, R-25: soạn mới làm trống hai ô và bỏ mã đợt gửi khỏi địa chỉ trang.
  const composeNew = () => {
    setSubject('');
    setBody('');
    setError(null);
    setSearchParams({}, { replace: true });
  };

  // SPEC-6/R-22, ASM-19: tiếng Việt hiện nguyên văn câu server; tiếng Anh ghép từ tiêu đề đã bỏ ký tự trắng hai đầu và N.
  const prompt = dialog === null ? '' : lang === 'vi' ? dialog.prompt : text.prompt(subject.trim(), dialog.n);
  const done = status !== null && isAnnouncementDone(status);
  const sendingNow = announcementId !== null && polling.failure === null && status !== null && !done;

  const confirmDialog = dialog !== null && (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby="announcement-prompt" className="dialog-box">
        <p id="announcement-prompt">{prompt}</p>
        <div className="announcements-actions">
          <Button variant="primary" onClick={() => void confirm()} disabled={sending}>
            {text.confirmSend}
          </Button>
          <Button onClick={() => setDialog(null)} disabled={sending}>
            {text.cancel}
          </Button>
        </div>
      </div>
    </div>
  );

  if (announcementId !== null) {
    return (
      <main className="announcements-page">
        <h1>{strings.admin.announcementsLink}</h1>
        {sendingNow && <p role="status">{text.progress(status.sent_count, status.recipient_count)}</p>}
        {polling.failure === 'stopped' && <ErrorBanner message={common.progressFailed} retryLabel={common.retry} onRetry={polling.retry} />}
        {polling.failure === 'not_found' && <ErrorBanner message={common.runNotFound} />}
        {done && (
          <>
            <p role="status">{text.result(status.sent_count, status.recipient_count)}</p>
            {status.failures.length > 0 && (
              <div className="admin-card announcements-card">
                <table className="announcements-table">
                  <thead>
                    <tr>
                      <th scope="col">{text.columns.address}</th>
                      <th scope="col">{text.columns.error}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {status.failures.map((failure) => (
                      <tr key={failure.account_id}>
                        <td>{failure.address}</td>
                        <td>{failure.error_text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
        {(done || polling.failure !== null) && (
          <div className="announcements-actions">
            {/* SPEC-6/R-22: chỉ hiện khi có alias lỗi; chỉ gửi tới các alias lỗi, qua hộp thoại xác nhận. */}
            {done && status.failures.length > 0 && (
              <Button variant="primary" onClick={() => void ask(announcementId)} disabled={asking}>
                {text.resend}
              </Button>
            )}
            <Button onClick={composeNew}>{text.new}</Button>
          </div>
        )}
        {confirmDialog}
      </main>
    );
  }

  return (
    <main className="announcements-page">
      <h1>{strings.admin.announcementsLink}</h1>
      <div className="admin-card announcements-form">
        <label>
          {text.subject}
          {/* SPEC-6/R-22: ô một dòng; tab và chuỗi dán có xuống dòng vẫn gửi nguyên để server báo mã. */}
          <input type="text" value={subject} onChange={(event) => setSubject(event.target.value)} />
        </label>
        <label>
          {text.body}
          <textarea rows={8} value={body} onChange={(event) => setBody(event.target.value)} />
        </label>
        <div className="announcements-actions">
          <Button variant="primary" onClick={() => void ask()} disabled={asking}>
            {text.send}
          </Button>
        </div>
        {error !== null && <p className="announcements-error">{error === 'unexpected' ? common.unexpected : text.errors[error]}</p>}
      </div>

      {confirmDialog}
    </main>
  );
}
