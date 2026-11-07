import { type FormEvent, useState } from 'react';
import { apiFetch } from '../../api/client';
import { currentStrings, useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';

interface ErrorBody {
  code?: string;
  details?: { explanation?: unknown };
}

// SPEC-6/R-10: máy chủ trả mã (DSN-1/API-40), web viết chữ. Thứ tự xét: mã đã nêu, rồi lỗi máy chủ, rồi mọi lỗi 4xx khác.
async function messageFor(response: Response): Promise<string> {
  const { errors } = currentStrings().admin.hubs.add;
  const body = (await response.json().catch(() => ({}))) as ErrorBody;
  const explanation = body.details?.explanation;
  if (body.code === 'HUB_IMPERSONATION_FAILED' && typeof explanation === 'string' && explanation.trim() !== '') return explanation;
  if (body.code === 'HUB_ALREADY_EXISTS') return errors.exists;
  if (body.code === 'HUB_IS_DIRECTORY_ADMIN') return errors.directoryAdmin;
  if (body.code === 'HUB_NOT_LICENSED_USER') return errors.notLicensed;
  return response.status >= 500 ? errors.retry : errors.checkAddress;
}

// SPEC-6/R-10: thêm thành công thì ô được xóa và `onAdded` tải lại danh sách; bị từ chối thì banner ngay dưới form, mất khi gõ lại hoặc gửi lại.
export function AddHubForm({ onAdded }: { onAdded: () => void }) {
  const strings = useStrings();
  const text = strings.admin.hubs.add;
  const [address, setAddress] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const empty = address.trim() === '';

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (empty || pending) return;
    setError(undefined);
    setPending(true);
    try {
      const response = await apiFetch('/api/admin/hubs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ address: address.trim() }),
      });
      if (response.ok) {
        setAddress('');
        onAdded();
        return;
      }
      // 401: apiFetch đã xóa phiên và route guard đưa về đăng nhập; không hiện banner thêm hub.
      if (response.status !== 401) setError(await messageFor(response));
    } catch {
      setError(text.errors.retry);
    } finally {
      setPending(false);
    }
  };

  return (
    <>
      <form onSubmit={onSubmit} className="hubs-add">
        <label>
          {text.address}
          <input
            type="text"
            name="address"
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              setError(undefined);
            }}
          />
        </label>
        <Button type="submit" variant="primary" disabled={empty || pending}>
          {text.submit}
        </Button>
      </form>
      {error !== undefined && <ErrorBanner message={error} />}
    </>
  );
}
