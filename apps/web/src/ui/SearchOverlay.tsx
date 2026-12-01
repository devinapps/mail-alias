import { Search, X } from 'lucide-react';
import { type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { useStrings } from '../i18n';
import { IconButton } from './IconButton';

// SPEC-5/R-17, R-12 (RZ-09, ASM-07): dưới 768px ô tìm của ứng dụng là icon ở thanh trên; bấm thì thanh tìm phủ lên thanh trên
// (cao 52px, rộng hết thanh, ô nhập nhận tiêu điểm), có nút đóng, Esc đóng kể cả khi ô rỗng, Enter có từ khóa thì đóng (form của ứng dụng tìm).
// Phải nằm trong thanh trên (`position: relative`) để phủ đúng thanh.
export function SearchOverlay({ children }: { children: ReactNode }) {
  const labels = useStrings().nav;
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) overlay.current?.querySelector('input')?.focus();
    else if (wasOpen.current) opener.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const close = () => setOpen(false);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') close();
  };
  // SPEC-5/R-12: Enter với ô rỗng hay chỉ có dấu cách không làm gì, thanh tìm ở lại.
  const onSubmit = (event: FormEvent) => {
    const input = (event.target as HTMLElement).querySelector('input');
    if (input !== null && input.value.trim() !== '') close();
  };

  return (
    <>
      <IconButton
        label={labels.openSearch}
        icon={<Search size={18} aria-hidden="true" />}
        onClick={(event) => {
          opener.current = event.currentTarget;
          setOpen(true);
        }}
      />
      {open && (
        <div ref={overlay} className="search-overlay" onKeyDown={onKeyDown} onSubmit={onSubmit}>
          <div className="search-overlay-field">{children}</div>
          <IconButton label={labels.closeSearch} icon={<X size={18} aria-hidden="true" />} onClick={close} />
        </div>
      )}
    </>
  );
}
