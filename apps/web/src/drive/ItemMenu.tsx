import { useEffect, useRef } from 'react';
import type { ItemAction } from './selection';

// Nhãn theo đúng chữ của SPEC-9/AC-68, AC-69.
export const actionLabels: Record<ItemAction, string> = {
  open: 'Open',
  preview: 'Preview',
  star: 'Star',
  unstar: 'Remove star',
  share: 'Share',
  rename: 'Rename',
  move: 'Move',
  download: 'Download',
  trash: 'Move to trash',
  restore: 'Restore',
  deleteForever: 'Delete forever',
};

interface ItemMenuProps {
  actions: ItemAction[];
  x: number;
  y: number;
  onAction: (action: ItemAction) => void;
  onClose: () => void;
}

// SPEC-9/R-21: menu chuột phải chỉ có thao tác hợp lệ cho mọi mục đang chọn; bấm ra ngoài thì đóng (Escape do phím tắt trang).
export function ItemMenu({ actions, x, y, onAction, onClose }: ItemMenuProps) {
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const away = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [onClose]);
  return (
    <ul ref={ref} role="menu" className="drive-menu" style={{ position: 'fixed', left: x, top: y }}>
      {actions.map((action) => (
        <li key={action} role="none">
          <button type="button" role="menuitem" onClick={() => onAction(action)}>
            {actionLabels[action]}
          </button>
        </li>
      ))}
    </ul>
  );
}
