import { useState } from 'react';
import { type ApiFailure, setHubState } from '../api';
import { currentStrings, useStrings } from '../../i18n';
import { Button } from '../../ui/Button';

interface Props {
  hub: { id: string; address: string; state: 'enabled' | 'disabled' };
  // Chữ lỗi để trang hiện dưới hàng; undefined xóa dòng lỗi.
  onError: (message: string | undefined) => void;
  onChanged: () => void;
}

// SPEC-6/R-16: mã lỗi thành chữ; HUB_IMPERSONATION_FAILED hiện nguyên văn giải thích API trả, thiếu thì câu UI-28. 401 do apiFetch xử lý.
const failureText = (failure: ApiFailure): string | undefined => {
  const { hubs, common } = currentStrings().admin;
  const errors = hubs.toggleErrors;
  if (failure.status === 401) return undefined;
  if (failure.code === 'HUB_HAS_ACCOUNTS') return errors.hasAccounts;
  if (failure.code === 'HUB_ALREADY_DISABLED') return errors.alreadyDisabled;
  if (failure.code === 'HUB_ALREADY_ENABLED') return errors.alreadyEnabled;
  if (failure.code === 'HUB_IMPERSONATION_FAILED') {
    const explanation = (failure.details as { explanation?: unknown } | undefined)?.explanation;
    return typeof explanation === 'string' && explanation !== '' ? explanation : errors.impersonationFailed;
  }
  return common.unexpected;
};

// SPEC-6/R-16: "Tắt hub" hỏi xác nhận, "Bật hub" gửi ngay; nút khóa khi chờ; thành công thì trang tải lại.
export function HubToggle({ hub, onError, onChanged }: Props) {
  const text = useStrings().admin.hubs;
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const action = hub.state === 'enabled' ? 'disable' : 'enable';

  const send = async () => {
    setConfirming(false);
    setPending(true);
    try {
      await setHubState(hub.id, action);
      onChanged();
    } catch (failure) {
      onError(failureText(failure as ApiFailure) ?? undefined);
    } finally {
      setPending(false);
    }
  };

  const click = () => {
    onError(undefined);
    if (action === 'disable') setConfirming(true);
    else void send();
  };

  return (
    <>
      <Button disabled={pending} onClick={click}>
        {text.actions[action]}
      </Button>
      {confirming && (
        <div className="hub-dialog-overlay">
          <div role="dialog" aria-modal="true" aria-labelledby={`hub-disable-${hub.id}`} className="hub-dialog">
            <h2 id={`hub-disable-${hub.id}`}>{hub.address}</h2>
            <p>{text.disableConfirm(hub.address)}</p>
            <div className="hub-dialog-actions">
              <Button className="hub-dialog-confirm" onClick={() => void send()}>
                {text.actions.disable}
              </Button>
              <Button onClick={() => setConfirming(false)}>{text.capacity.cancel}</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
