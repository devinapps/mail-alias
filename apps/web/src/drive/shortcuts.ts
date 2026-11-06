import { useEffect, useRef } from 'react';

export interface ShortcutHandlers {
  focusSearch: () => void;
  move: (step: 1 | -1) => void;
  open: () => void;
  remove: () => void;
  selectAll: () => void;
  escape: () => void;
  // PLAN-10/TK-14: phím n mở menu New.
  openNew: () => void;
}

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'checkbox'));

// SPEC-9/R-21, DSN-3/RZ-21: phím tắt bắt ở cấp trang; trong ô chữ chỉ Escape chạy (rời ô); Cmd/Ctrl-N không bị chặn.
export function useDriveShortcuts(handlers: ShortcutHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const h = ref.current;
      if (isTextField(event.target)) {
        if (event.key === 'Escape') (event.target as HTMLElement).blur();
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'a') {
        event.preventDefault();
        h.selectAll();
        return;
      }
      if (mod || event.altKey) return;
      switch (event.key) {
        case '/':
          event.preventDefault();
          h.focusSearch();
          break;
        case 'ArrowDown':
        case 'ArrowUp':
          event.preventDefault();
          h.move(event.key === 'ArrowDown' ? 1 : -1);
          break;
        case 'Enter':
          // Enter trên nút hay liên kết là bấm nút đó, không phải mở mục.
          if (event.target instanceof HTMLElement && event.target.closest('button, a')) return;
          h.open();
          break;
        case 'Delete':
        case 'Backspace':
          h.remove();
          break;
        case 'n':
          event.preventDefault();
          h.openNew();
          break;
        case 'Escape':
          h.escape();
          break;
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}
