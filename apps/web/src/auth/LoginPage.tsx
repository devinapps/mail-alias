import { type FormEvent, useState } from 'react';
import { apiFetch } from '../api/client';
import { useSupportContactEmail } from '../config/runtime-config';
import { currentStrings, useStrings } from '../i18n';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import './auth-form.css';
import { type ResetNotice, type Role, sessionStore } from './session-store';

interface ErrorBody {
  code?: string;
  referenceId?: string;
  details?: { lockMinutes?: number };
}

interface LoginResult {
  role: Role;
  displayName: string;
  mustChangePassword: boolean;
  resetNotices: readonly ResetNotice[];
}

// DSN-1/API-01: dựng câu tiếng Việt từ mã lỗi của máy chủ (máy chủ trả mã, client viết chữ: SPEC-1/R-10).
async function messageFor(response: Response): Promise<string> {
  const { errors } = currentStrings().login;
  const body = (await response.json().catch(() => ({}))) as ErrorBody;
  const reference = body.referenceId;
  switch (body.code) {
    case 'INVALID_CREDENTIALS':
      return errors.invalidCredentials;
    case 'TOO_MANY_ATTEMPTS':
      if (typeof body.details?.lockMinutes === 'number') return errors.tooManyAttempts(body.details.lockMinutes);
      break;
    case 'ACCOUNT_NOT_SET_UP':
      return errors.notSetUp;
    case 'MAILBOX_UNAVAILABLE':
      if (reference) return errors.mailboxUnavailable(reference);
      break;
  }
  return reference ? `${errors.unexpected} ${errors.reference(reference)}` : errors.unexpected;
}

export function LoginPage() {
  const strings = useStrings();
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const supportEmail = useSupportContactEmail();
  const passwordUpdated = sessionStore.passwordUpdated();

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    setPending(true);
    try {
      const response = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address, password }),
      });
      if (response.ok) {
        const { role, displayName, mustChangePassword, resetNotices } = (await response.json()) as LoginResult;
        // Máy chủ chuẩn hóa địa chỉ bằng trim và chữ thường (DSN-1/RZ-01); kho lưu đúng dạng đó. Route guard đưa tới Inbox, khu admin hay màn hình đổi mật khẩu.
        sessionStore.set({ address: address.trim().toLowerCase(), displayName, role, mustChangePassword, resetNotices });
        return;
      }
      setPassword('');
      setError(await messageFor(response));
    } catch {
      setPassword('');
      setError(strings.login.errors.unexpected);
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="auth-page auth-page-login">
      <div className="auth-card">
        <h1>{strings.login.title}</h1>
        {passwordUpdated && (
          <p role="status" className="auth-notice">
            {strings.login.passwordUpdated}
          </p>
        )}
        <form onSubmit={onSubmit} className="auth-form">
          <label>
            {strings.login.address}
            <input type="text" name="address" autoComplete="username" value={address} onChange={(event) => setAddress(event.target.value)} />
          </label>
          <label>
            {strings.login.password}
            <input type="password" name="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {error && <ErrorBanner message={error} />}
          <Button type="submit" variant="primary" className="auth-submit" disabled={pending}>
            {pending ? strings.login.submitting : strings.login.submit}
          </Button>
        </form>
        <p className="auth-aside">
          {strings.login.forgot.text} {supportEmail ? <a href={`mailto:${supportEmail}`}>{strings.login.forgot.link}</a> : strings.login.forgot.link}
        </p>
      </div>
    </main>
  );
}
