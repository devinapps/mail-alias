import { type FormEvent, useState } from 'react';
import { type ApiFailure, createAdmin } from '../api';
import { currentStrings, useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import './dialogs.css';

interface Props {
  onCreated: () => void;
  onCancel: () => void;
}

// SPEC-6/R-13: 400 INVALID_ACCOUNT_INPUT liệt kê mọi lỗi đầu vào cùng lúc (SPEC-2/R-02); 409 xung đột kèm tên server nêu (SPEC-2/R-03); khác thì UI-12.
function errorLines(failure: ApiFailure): string[] {
  const { create, createAdmin: text } = currentStrings().admin.accounts;
  if (failure.status === 401) return [];
  if (failure.status === 400 && failure.code === 'INVALID_ACCOUNT_INPUT') {
    const byField = (failure.details as { errors?: Record<string, string[]> } | undefined)?.errors ?? {};
    const lines = Object.entries(byField).flatMap(([field, codes]) => codes.map((code) => (field === 'password' ? create.passwordRule(code) : (create.fields[field]?.[code] ?? create.errors.invalid))));
    return lines.length > 0 ? lines : [create.errors.invalid];
  }
  if (failure.status === 409 && failure.code === 'ACCOUNT_ADDRESS_EXISTS') return [create.errors.exists];
  if (failure.status === 409 && failure.code === 'DIRECTORY_ADDRESS_CONFLICT') {
    const details = (failure.details ?? {}) as { holder?: string; address?: string };
    return [text.conflict(String(details.address ?? ''), String(details.holder ?? ''))];
  }
  return [text.failed];
}

// SPEC-6/R-13: theo khuôn CreateAliasForm (R-04) nhưng ba ô, không ô hub; chỉ đóng bằng "Hủy" hoặc khi tạo xong; AccountsPage mount lại mỗi lần mở nên ô trống.
export function CreateAdminForm({ onCreated, onCancel }: Props) {
  const strings = useStrings();
  const text = strings.admin.accounts.createAdmin;
  const [address, setAddress] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    setErrors([]);
    setPending(true);
    try {
      await createAdmin({ address, display_name: displayName, password });
      onCreated();
    } catch (failure) {
      setErrors(errorLines(failure as ApiFailure));
      setPending(false);
    }
  };

  return (
    <div className="dialog-overlay">
      <section role="dialog" aria-modal="true" aria-label={text.title} className="dialog-box">
        <form aria-label={text.title} className="admin-form" onSubmit={(event) => void onSubmit(event)}>
          <h2>{text.title}</h2>
          <label>
            {text.address}
            <input type="text" name="address" value={address} onChange={(event) => setAddress(event.target.value)} />
          </label>
          <label>
            {text.displayName}
            <input type="text" name="display_name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
          </label>
          <label>
            {text.password}
            <input type="password" name="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          {errors.map((line) => (
            <ErrorBanner key={line} message={line} />
          ))}
          <div className="admin-form-actions">
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? text.submitting : text.submit}
            </Button>
            <Button onClick={onCancel}>{strings.admin.accounts.create.cancel}</Button>
          </div>
        </form>
      </section>
    </div>
  );
}
