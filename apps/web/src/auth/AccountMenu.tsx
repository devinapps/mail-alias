import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { strings } from '../i18n/vi';

interface AccountMenuProps {
  displayName: string;
  logoutPending: boolean;
  onLogout: () => void;
}

// SPEC-5/R-09 (1.0.0, SRC-53): nút tên hiển thị và "▾" mở menu Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất.
// Đóng khi bấm ra ngoài, nhấn Esc hay chọn một mục; nút và các mục là phần tử bấm được theo thứ tự Tab, Enter chọn.
export function AccountMenu({ displayName, logoutPending, onLogout }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  // SPEC-5/AC-23: yêu cầu đăng xuất kết thúc (lỗi) thì menu đóng, kể cả khi người dùng mở lại menu trong lúc chờ.
  const wasPending = useRef(logoutPending);
  useEffect(() => {
    if (wasPending.current && !logoutPending) setOpen(false);
    wasPending.current = logoutPending;
  }, [logoutPending]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div
      className="account-menu"
      ref={root}
      onKeyDown={(event) => {
        // Esc đóng menu dù tiêu điểm đang ở nút hay ở một mục.
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        data-session-part="menu"
        className="account-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span data-session-part="name" className="session-bar-name" title={displayName}>
          {displayName}
        </span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div role="menu" className="account-menu-list">
          <button type="button" role="menuitem" onClick={() => go('/change-password')}>
            {strings.changePassword.title}
          </button>
          <button type="button" role="menuitem" data-session-part="history" onClick={() => go('/security-history')}>
            {strings.securityHistory.link}
          </button>
          <button
            type="button"
            role="menuitem"
            data-session-part="logout"
            className="account-menu-danger"
            disabled={logoutPending}
            onClick={() => {
              setOpen(false);
              onLogout();
            }}
          >
            {strings.logout.button}
          </button>
        </div>
      )}
    </div>
  );
}
