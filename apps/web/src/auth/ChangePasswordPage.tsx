import { type FormEvent, useState } from 'react';
import { apiFetch } from '../api/client';
import { currentStrings, useStrings } from '../i18n';
import { MailFrame } from '../mail/MailLayout';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import './auth-form.css';
import { PASSWORD_RULES, type PasswordRule, validatePasswordRules } from './password-rules';
import { sessionStore } from './session-store';

interface ErrorBody {
  code?: string;
  details?: { violations?: string[] };
}

type Failure = { kind: 'text'; text: string; field?: 'current' | 'confirm' } | { kind: 'rules'; rules: PasswordRule[] };

const isRule = (value: string): value is PasswordRule => (PASSWORD_RULES as readonly string[]).includes(value);

// DSN-1/API-04: máy chủ trả mã, client viết chữ. 401 không xử lý ở đây: apiFetch đã xóa phiên và route guard đưa về đăng nhập.
async function failureFor(response: Response): Promise<Failure> {
  const { errors } = currentStrings().changePassword;
  const body = (await response.json().catch(() => ({}))) as ErrorBody;
  switch (body.code) {
    case 'CURRENT_PASSWORD_INCORRECT':
      return { kind: 'text', text: errors.currentIncorrect, field: 'current' };
    case 'PASSWORD_UNCHANGED':
      return { kind: 'text', text: errors.unchanged };
    case 'PASSWORD_POLICY': {
      const rules = (body.details?.violations ?? []).filter(isRule);
      if (rules.length > 0) return { kind: 'rules', rules };
      break;
    }
  }
  return { kind: 'text', text: errors.unexpected };
}

export function ChangePasswordPage() {
  const strings = useStrings();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [failure, setFailure] = useState<Failure>();
  const [pending, setPending] = useState(false);
  const violated = validatePasswordRules(next);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // SPEC-1/R-11: xác nhận khác mật khẩu mới thì báo lỗi và không gửi request nào.
    if (confirm !== next) {
      setFailure({ kind: 'text', text: strings.changePassword.errors.mismatch, field: 'confirm' });
      return;
    }
    setFailure(undefined);
    setPending(true);
    try {
      const response = await apiFetch('/api/auth/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      if (response.ok) {
        // Máy chủ đã xóa mọi phiên của tài khoản (SPEC-1/R-10); route guard đưa về đăng nhập, nơi hiện câu "Mật khẩu đã được cập nhật".
        sessionStore.endAfterPasswordChange();
        return;
      }
      if (response.status !== 401) setFailure(await failureFor(response));
    } catch {
      setFailure({ kind: 'text', text: strings.changePassword.errors.unexpected });
    } finally {
      setPending(false);
    }
  };

  // SPEC-7/R-03: thẻ biểu mẫu, danh sách yêu cầu có dấu, lỗi bằng banner và viền ô theo trường.
  return (
    <MailFrame>
      <main className="auth-page">
        <div className="auth-card">
          <h1>{strings.changePassword.title}</h1>
          <form onSubmit={onSubmit} className="auth-form">
            <label>
              {strings.changePassword.current}
              <input type="password" name="currentPassword" autoComplete="current-password" required aria-invalid={failure?.kind === 'text' && failure.field === 'current' ? true : undefined} value={current} onChange={(event) => setCurrent(event.target.value)} />
            </label>
            <label>
              {strings.changePassword.next}
              <input type="password" name="newPassword" autoComplete="new-password" required aria-describedby="password-rules" value={next} onChange={(event) => setNext(event.target.value)} />
            </label>
            <ul id="password-rules" className="auth-rules" aria-label={strings.changePassword.rulesLabel}>
              {PASSWORD_RULES.map((rule) => (
                <li key={rule} data-met={!violated.includes(rule)}>
                  <span>{violated.includes(rule) ? strings.changePassword.unmet : strings.changePassword.met} </span>
                  {strings.changePassword.rules[rule]}
                </li>
              ))}
            </ul>
            <label>
              {strings.changePassword.confirm}
              <input type="password" name="confirmPassword" autoComplete="new-password" required aria-invalid={failure?.kind === 'text' && failure.field === 'confirm' ? true : undefined} value={confirm} onChange={(event) => setConfirm(event.target.value)} />
            </label>
            {failure?.kind === 'text' && <ErrorBanner message={failure.text} />}
            {failure?.kind === 'rules' && (
              <div role="alert" className="ui-error-banner auth-policy">
                <p>{strings.changePassword.errors.policy}</p>
                <ul>
                  {failure.rules.map((rule) => (
                    <li key={rule}>{strings.changePassword.rules[rule]}</li>
                  ))}
                </ul>
              </div>
            )}
            <Button type="submit" variant="primary" className="auth-submit" disabled={pending}>
              {pending ? strings.changePassword.submitting : strings.changePassword.submit}
            </Button>
          </form>
        </div>
      </main>
    </MailFrame>
  );
}
