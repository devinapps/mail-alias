import { useEffect, useRef } from 'react';
import { Link, NavLink } from 'react-router';
import './ui.css';

export interface ViewRowItem {
  to: string;
  label: string;
  // Ứng dụng chọn view không bằng đường dẫn (Drive dùng tham số truy vấn) thì tự nói mục nào đang chọn; không có thì theo URL (NavLink).
  current?: boolean;
}

// SPEC-5/R-22 (RZ-25): hàng chọn view cuộn ngang ngay dưới thanh trên ở dưới 768px; mục đang chọn `aria-current` và được cuộn vào tầm nhìn khi mở.
// Hàng tự cuộn ngang trong chính nó (ui.css) nên trang không cuộn ngang. AppShell chỉ dựng nó ở dưới 768px.
export function ViewRow({ label, items }: { label: string; items: readonly ViewRowItem[] }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    row.current?.querySelector('[aria-current="page"]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, []);
  return (
    <nav ref={row} aria-label={label} className="view-row">
      {items.map(({ to, label: text, current }) =>
        current === undefined ? (
          <NavLink key={to} to={to} end>
            {text}
          </NavLink>
        ) : (
          <Link key={to} to={to} aria-current={current ? 'page' : undefined}>
            {text}
          </Link>
        ),
      )}
    </nav>
  );
}
