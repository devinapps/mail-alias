import { useState } from 'react';
import { type AccountItem, type ApiFailure, deleteAccount } from '../api';
import { currentStrings, useStrings } from '../../i18n';
import { Button } from '../../ui/Button';
import { ErrorBanner } from '../../ui/ErrorBanner';
import './dialogs.css';

interface Props {
  account: AccountItem;
  onClose: () => void;
  onChanged: () => void;
}

const failureText = (failure: ApiFailure): string | undefined => {
  const { errors } = currentStrings().admin.accounts.dialog;
  // 401: apiFetch đã xóa phiên và route guard đưa về đăng nhập.
  if (failure.status === 401) return undefined;
  if (failure.status === 400 && failure.code === 'CONFIRM_ADDRESS') return errors.confirmAddress;
  if (failure.status === 409 && failure.code === 'CANNOT_DELETE_SELF') return errors.self;
  if (failure.status === 409 && failure.code === 'PROCESSING') return errors.processing;
  if (failure.status === 409 && failure.code === 'LAST_ADMIN') return errors.lastAdmin;
  if (failure.status === 404) return errors.notFound;
  if (failure.status === 501) return errors.notReady;
  return errors.unexpected;
};

// SPEC-2/R-08, AC-20, AC-24: hộp thoại nêu địa chỉ ở MỌI lần mở; chỉ nút xác nhận mới gọi API. Trang gắn hộp thoại theo từng lần bấm Xóa nên trạng thái luôn mới.
export function DeleteDialog({ account, onClose, onChanged }: Props) {
  const strings = useStrings();
  const text = strings.admin.accounts.dialog;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const [leftovers, setLeftovers] = useState<{ resource: string; detail: string }[]>();

  const confirm = async () => {
    setError(undefined);
    setPending(true);
    try {
      const result = await deleteAccount(account.id, account.address);
      if ('deleted' in result) {
        onChanged();
        onClose();
      } else {
        setLeftovers(result.leftovers);
        onChanged();
      }
    } catch (failure) {
      setError(failureText(failure as ApiFailure) ?? undefined);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby="delete-account-title" className="dialog-box">
        <h2 id="delete-account-title">{text.title}</h2>
        <p>{text.question(account.address)}</p>
        {error !== undefined && <ErrorBanner message={error} />}
        {leftovers !== undefined && (
          <div role="alert" className="dialog-leftovers">
            <p>{text.leftoverTitle}</p>
            <ul>
              {leftovers.map((item) => (
                <li key={`${item.resource}-${item.detail}`}>{text.leftover(item.resource, item.detail)}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="admin-form-actions">
          {leftovers === undefined && (
            <Button className="dialog-confirm" disabled={pending} onClick={() => void confirm()}>
              {pending ? text.pending : text.confirm}
            </Button>
          )}
          <Button onClick={onClose}>{leftovers === undefined ? text.cancel : text.close}</Button>
        </div>
      </div>
    </div>
  );
}
