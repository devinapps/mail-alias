import { useState } from 'react';
import { apiFetch } from '../api/client';
import { currentStrings, useStrings } from '../i18n';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import './accounts/dialogs.css';

interface Props {
  accountId: string;
  address: string;
  // Danh sách tài khoản biết đích là alias đang dùng (có hub): hiện bước xác nhận trước khi gửi gì.
  inUse: boolean;
  action: 'grant' | 'revoke';
  onClose: () => void;
  onChanged: () => void;
}

type Outcome = { kind: 'done' } | { kind: 'unchanged' } | { kind: 'text'; text: string };

// DSN-1/API-09, API-10: máy chủ trả mã, client viết chữ. 401 không xử lý ở đây: apiFetch đã xóa phiên và route guard đưa về đăng nhập.
async function outcomeFor(response: Response): Promise<Outcome | 'confirm'> {
  const { errors } = currentStrings().admin.adminRole;
  const body = (await response.json().catch(() => ({}))) as { code?: string; changed?: boolean };
  if (response.ok) return body.changed === false ? { kind: 'unchanged' } : { kind: 'done' };
  if (response.status === 409 && body.code === 'CONFIRMATION_REQUIRED') return 'confirm';
  if (response.status === 409 && body.code === 'LAST_ADMIN') return { kind: 'text', text: errors.lastAdmin };
  if (response.status === 409 && body.code === 'ADMIN_ONLY_LOGIN') return { kind: 'text', text: errors.adminOnlyLogin };
  if (response.status === 403) return { kind: 'text', text: errors.forbidden };
  if (response.status === 404) return { kind: 'text', text: errors.notFound };
  return { kind: 'text', text: errors.unexpected };
}

// SPEC-1/R-17, F-05, DSN-1/RZ-17: xác nhận do máy chủ kiểm; hộp thoại chỉ hỏi trước khi biết (inUse) hoặc khi máy chủ đòi (409).
export function AdminRoleDialog({ accountId, address, inUse, action, onClose, onChanged }: Props) {
  const strings = useStrings();
  const text = strings.admin.adminRole;
  const [confirming, setConfirming] = useState(action === 'grant' && inUse);
  const [outcome, setOutcome] = useState<Outcome>();
  const [pending, setPending] = useState(false);

  const send = async () => {
    setOutcome(undefined);
    setPending(true);
    try {
      const url = `/api/admin/accounts/${accountId}/admin-role`;
      const response =
        action === 'grant'
          ? await apiFetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(confirming ? { confirmed: true } : {}) })
          : await apiFetch(url, { method: 'DELETE' });
      const result = await outcomeFor(response);
      if (result === 'confirm') setConfirming(true);
      else if (response.status !== 401) {
        setOutcome(result);
        if (result.kind === 'done') onChanged();
      }
    } catch {
      setOutcome({ kind: 'text', text: text.errors.unexpected });
    } finally {
      setPending(false);
    }
  };

  const finished = outcome?.kind === 'done' || outcome?.kind === 'unchanged';
  const title = action === 'grant' ? text.grantTitle : text.revokeTitle;
  const submit = action === 'grant' ? (confirming ? text.confirm : text.grant) : text.revoke;

  // SPEC-6/R-14: popup trên lớp phủ, nút chính cùng chữ với nút ở dòng và "Hủy"; lỗi là một dòng màu #b91c1c (ErrorBanner).
  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby="admin-role-title" className="dialog-box">
        <h2 id="admin-role-title">{title}</h2>
        <p>
          {text.target}: {address}
        </p>
        {confirming && !finished && <p>{text.confirmText}</p>}
        {outcome?.kind === 'done' && <p role="status">{text.done}</p>}
        {outcome?.kind === 'unchanged' && <p role="status">{text.unchanged}</p>}
        {outcome?.kind === 'text' && <ErrorBanner message={outcome.text} />}
        <div className="admin-form-actions">
          {!finished && (
            <Button variant="primary" disabled={pending} onClick={() => void send()}>
              {pending ? text.pending : submit}
            </Button>
          )}
          <Button onClick={onClose}>{finished ? text.close : text.cancel}</Button>
        </div>
      </div>
    </div>
  );
}
