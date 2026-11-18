import { type FormEvent, useEffect, useState } from 'react';
import { type ApiFailure, type SelectableHubs, createAlias, listSelectableHubs } from '../api';
import { currentStrings, useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import './dialogs.css';

interface Props {
  onCreated: () => void;
  onCancel: () => void;
}

// DSN-1/API-31: 400 INVALID_ACCOUNT_INPUT nêu lỗi từng trường bằng mã; máy chủ trả mã, web viết chữ.
function errorLines(failure: ApiFailure): string[] {
  const { errors, fields, passwordRule } = currentStrings().admin.accounts.create;
  if (failure.status === 401) return [];
  if (failure.status === 400 && failure.code === 'INVALID_ACCOUNT_INPUT') {
    const byField = ((failure.details as { errors?: Record<string, string[]> } | undefined)?.errors ?? {}) as Record<string, string[]>;
    const lines = Object.entries(byField).flatMap(([field, codes]) => codes.map((code) => (field === 'password' ? passwordRule(code) : (fields[field]?.[code] ?? errors.invalid))));
    return lines.length > 0 ? lines : [errors.invalid];
  }
  if (failure.status === 409) {
    if (failure.code === 'ACCOUNT_ADDRESS_EXISTS') return [errors.exists];
    if (failure.code === 'DIRECTORY_ADDRESS_CONFLICT') return [errors.directory(String((failure.details as { holder?: string } | undefined)?.holder ?? ''))];
    if (failure.code === 'PROCESSING') return [errors.processing];
    if (failure.code === 'HUB_FULL') return [errors.hubFull];
    if (failure.code === 'HUB_UNAVAILABLE') return [errors.hubUnavailable];
    if (failure.code === 'NO_HUB_CAPACITY') return [errors.noCapacity];
  }
  if (failure.status === 501) return [errors.notReady];
  return [errors.unexpected];
}

// SPEC-2/R-11, AC-38: ô chọn chỉ liệt kê hub máy chủ trả (enabled, còn chỗ) kèm tải/sức chứa, mặc định hub ít tải nhất do máy chủ chọn.
export function CreateAliasForm({ onCreated, onCancel }: Props) {
  const strings = useStrings();
  const text = strings.admin.accounts.create;
  const [hubs, setHubs] = useState<SelectableHubs>();
  const [hubsFailed, setHubsFailed] = useState(false);
  const [hubId, setHubId] = useState('');
  const [address, setAddress] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    listSelectableHubs().then(
      (loaded) => {
        setHubs(loaded);
        setHubId(loaded.default_hub_id ?? (loaded.items.length === 1 ? loaded.items[0]!.id : ''));
      },
      () => setHubsFailed(true),
    );
  }, []);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrors([]);
    setPending(true);
    try {
      await createAlias({ address, display_name: displayName, hub_id: hubId, password });
      setPassword('');
      onCreated();
    } catch (failure) {
      setErrors(errorLines(failure as ApiFailure));
    } finally {
      setPending(false);
    }
  };

  // SPEC-6/R-04 (1.1.0): popup trên lớp phủ như hộp thoại xóa; chỉ đóng bằng "Hủy" hoặc khi tạo xong (lớp phủ và Esc không đóng).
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
      <label>
        {text.hub}
        <select name="hub_id" value={hubId} onChange={(event) => setHubId(event.target.value)}>
          <option value="" disabled>
            {text.chooseHub}
          </option>
          {hubs?.items.map((hub) => (
            <option key={hub.id} value={hub.id}>
              {text.hubOption(hub.address, hub.load, hub.capacity)}
            </option>
          ))}
        </select>
      </label>
      {hubsFailed && <ErrorBanner message={text.hubsFailed} />}
      {hubs !== undefined && hubs.items.length === 0 && <ErrorBanner message={text.noHub} />}
      {errors.map((line) => (
        <ErrorBanner key={line} message={line} />
      ))}
      <div className="admin-form-actions">
        <Button type="submit" variant="primary" disabled={pending || hubId === ''}>
          {pending ? text.submitting : text.submit}
        </Button>
        <Button onClick={onCancel}>{text.cancel}</Button>
      </div>
    </form>
      </section>
    </div>
  );
}
