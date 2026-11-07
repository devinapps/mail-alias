import { type FormEvent, useState } from 'react';
import { apiFetch } from '../api/client';
import { PASSWORD_RULES, type PasswordRule } from '../auth/password-rules';
import { currentStrings, useStrings } from '../i18n';

interface Props {
  accountId: string;
  address: string;
  onClose: () => void;
}

type Outcome = { kind: 'done' } | { kind: 'text'; text: string } | { kind: 'rules'; rules: PasswordRule[] };

const isRule = (value: string): value is PasswordRule => (PASSWORD_RULES as readonly string[]).includes(value);

// DSN-1/API-08: máy chủ trả mã, client viết chữ. 401 không xử lý ở đây: apiFetch đã xóa phiên và route guard đưa về đăng nhập.
async function outcomeFor(response: Response): Promise<Outcome> {
  const { errors } = currentStrings().admin.temporaryPassword;
  if (response.ok) return { kind: 'done' };
  const body = (await response.json().catch(() => ({}))) as { code?: string; details?: { violations?: string[] } };
  if (response.status === 403) return { kind: 'text', text: errors.forbidden };
  if (response.status === 404) return { kind: 'text', text: errors.notFound };
  if (body.code === 'PASSWORD_POLICY') {
    const rules = (body.details?.violations ?? []).filter(isRule);
    return rules.length > 0 ? { kind: 'rules', rules } : { kind: 'text', text: errors.policyGeneric };
  }
  return { kind: 'text', text: errors.unexpected };
}

// SPEC-1/R-14, DSN-1/RZ-14: admin gõ mật khẩu tạm, máy chủ kiểm chính sách. Gắn vào danh sách tài khoản của PLAN-3.
export function TemporaryPasswordDialog({ accountId, address, onClose }: Props) {
  const strings = useStrings();
  const text = strings.admin.temporaryPassword;
  const [password, setPassword] = useState('');
  const [outcome, setOutcome] = useState<Outcome>();
  const [pending, setPending] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setOutcome(undefined);
    setPending(true);
    try {
      const response = await apiFetch(`/api/admin/accounts/${accountId}/temporary-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ temporaryPassword: password }),
      });
      const result = await outcomeFor(response);
      // Mật khẩu chỉ nằm trong ô nhập tới khi máy chủ nhận; thành công thì xóa.
      if (result.kind === 'done') setPassword('');
      if (response.status !== 401) setOutcome(result);
    } catch {
      setOutcome({ kind: 'text', text: text.errors.unexpected });
    } finally {
      setPending(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="temporary-password-title">
      <h2 id="temporary-password-title">{text.title}</h2>
      <p>
        {text.target}: {address}
      </p>
      <form onSubmit={onSubmit}>
        <label>
          {text.label}
          <input type="password" name="temporaryPassword" autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {outcome?.kind === 'done' && <p role="status">{text.done}</p>}
        {outcome?.kind === 'text' && <p role="alert">{outcome.text}</p>}
        {outcome?.kind === 'rules' && (
          <div role="alert">
            <p>{text.errors.policy}</p>
            <ul>
              {outcome.rules.map((rule) => (
                <li key={rule}>{strings.changePassword.rules[rule]}</li>
              ))}
            </ul>
          </div>
        )}
        <button type="submit" disabled={pending}>
          {pending ? text.submitting : text.submit}
        </button>
        <button type="button" onClick={onClose}>
          {text.close}
        </button>
      </form>
    </div>
  );
}
