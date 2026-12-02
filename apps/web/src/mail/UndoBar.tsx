import { useEffect } from 'react';
import { useStrings } from '../i18n';
import { Button } from '../ui/Button';
import { UNDO_VISIBLE_MS } from './thread-actions-state';

interface UndoBarProps {
  onUndo: () => void;
  // Hết hạn: chỉ ẩn thanh, không báo gì (SPEC-3/R-17).
  onExpire: () => void;
  busy: boolean;
}

// SPEC-5/AC-160: thanh cố định theo khung nhìn (conversation.css, .undo-bar) nên luôn thấy dù danh sách đã cuộn.
// SPEC-3/R-17, F-05: Undo hiện ngay sau khi xóa trong 10 giây; mất khi hết hạn, tải lại trang hay rời màn hình (thanh bị gỡ cùng màn hình).
export function UndoBar({ onUndo, onExpire, busy }: UndoBarProps) {
  const strings = useStrings();
  useEffect(() => {
    const timer = setTimeout(onExpire, UNDO_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [onExpire]);
  return (
    <p role="status" className="undo-bar">
      {strings.mailActions.movedToTrash}{' '}
      <Button disabled={busy} onClick={onUndo}>
        {strings.mailActions.undo}
      </Button>
    </p>
  );
}
