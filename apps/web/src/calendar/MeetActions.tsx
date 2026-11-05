import { useState } from 'react';
import '../admin/accounts/dialogs.css';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../ui/ErrorBanner';
import { removeMeet } from './api';
import { actionErrorText } from './EventActions';

// Chữ gỡ Meet tự chọn (chờ owner), ý theo SPEC-8/F-05 bước 1 và 2.
export const meetActionStrings = {
  removeMeet: 'Gỡ Meet',
  removeTitle: 'Gỡ Meet?',
  removeWarning: 'Người có link sẽ không vào được cuộc họp nữa.',
  confirmRemove: 'Xác nhận gỡ',
  keep: 'Không gỡ',
  sendUpdatePrompt: 'Đã gỡ Meet. Hãy gửi cập nhật cho khách.',
  sendUpdate: 'Gửi cập nhật',
} as const;

interface RemoveMeetDialogProps {
  eventId: string;
  onClose: () => void;
  onRemoved: () => void;
}

// SPEC-8/R-20: gỡ chỉ sau khi xác nhận cảnh báo người có link không vào được nữa; chỉ nút xác nhận gọi API-08 DELETE.
export function RemoveMeetDialog({ eventId, onClose, onRemoved }: RemoveMeetDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setError(null);
    setPending(true);
    try {
      await removeMeet(eventId);
      onRemoved();
    } catch (failure) {
      // 502 MEET_NOT_REMOVED chưa có câu riêng: actionErrorText dùng câu chung.
      setError(actionErrorText(failure));
      setPending(false);
    }
  };
  return (
    <div className="dialog-overlay">
      <div role="dialog" aria-modal="true" aria-labelledby="cal-meet-remove-title" className="dialog-box">
        <h2 id="cal-meet-remove-title">{meetActionStrings.removeTitle}</h2>
        <p>{meetActionStrings.removeWarning}</p>
        {error !== null && <ErrorBanner message={error} />}
        <div className="admin-form-actions">
          <Button onClick={onClose}>{meetActionStrings.keep}</Button>
          <Button className="dialog-confirm" disabled={pending} onClick={() => void confirm()}>
            {meetActionStrings.confirmRemove}
          </Button>
        </div>
      </div>
    </div>
  );
}

// SPEC-8/F-05 bước 2: sau khi gỡ, nhắc gửi cập nhật; nút mở form sửa để người tổ chức gửi bản cập nhật.
export function SendUpdatePrompt({ onSendUpdate }: { onSendUpdate: () => void }) {
  return (
    <div role="status">
      <p>{meetActionStrings.sendUpdatePrompt}</p>
      <Button onClick={onSendUpdate}>{meetActionStrings.sendUpdate}</Button>
    </div>
  );
}
