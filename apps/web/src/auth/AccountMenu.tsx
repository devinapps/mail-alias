import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { useStrings } from '../i18n';
import { Avatar } from '../ui/Avatar';
import { preferencesStore, usePreferences, type Prefs } from '../ui/preferences';
import { sessionStore } from './session-store';

// PLAN-6/TK-24, TK-25, SPEC-5/R-18: hai nhóm chọn; chữ ở vi.ts và en.ts.
const choiceGroups = [
  { key: 'lang', options: ['vi', 'en'] },
  { key: 'theme', options: ['light', 'dark', 'system'] },
] as const;

interface AccountMenuProps {
  displayName: string;
  // SPEC-5/R-09: email của tài khoản, dùng cho avatar khi tên hiển thị không có chữ cái.
  email?: string;
  logoutPending: boolean;
  onLogout: () => void;
}

// SPEC-5/R-09 (1.0.0, SRC-53; 4.0.0 thêm avatar): nút avatar, tên hiển thị và "▾" mở menu Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất.
// Đóng khi bấm ra ngoài, nhấn Esc hay chọn một mục; nút và các mục là phần tử bấm được theo thứ tự Tab, Enter chọn.
export function AccountMenu({ displayName, email, logoutPending, onLogout }: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const prefs = usePreferences();
  const strings = useStrings();
  const session = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  // SPEC-5/R-09 (3.1.0): phiên đang phải đổi mật khẩu (SPEC-1/R-14) không có mục "Chữ ký".
  const isAlias = session.kind === 'active' && session.session.role === 'alias' && !session.session.mustChangePassword;
  const labels = { lang: { label: strings.preferences.language, options: strings.preferences.langs }, theme: { label: strings.preferences.theme, options: strings.preferences.themes } };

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
        <Avatar name={displayName} email={email} />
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
          {/* SPEC-5/R-09 (3.1.0), SPEC-3/R-33: phiên alias có mục "Chữ ký" ngay sau "Đổi mật khẩu". */}
          {isAlias && (
            <button type="button" role="menuitem" onClick={() => go('/mail/signature')}>
              {strings.signature.title}
            </button>
          )}
          <button type="button" role="menuitem" data-session-part="history" onClick={() => go('/security-history')}>
            {strings.securityHistory.link}
          </button>
          {/* SPEC-5/R-09, R-18: hai nhóm "Ngôn ngữ" và "Giao diện" phía trên "Đăng xuất"; mục đang chọn có dấu chọn, đổi áp ngay. */}
          {choiceGroups.map((group) => (
            <div key={group.key} role="group" aria-label={labels[group.key].label} className="account-menu-group">
              <span aria-hidden="true" className="account-menu-group-label">
                {labels[group.key].label}
              </span>
              {group.options.map((value) => {
                const selected = prefs[group.key] === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      setOpen(false);
                      preferencesStore.set({ [group.key]: value } as Partial<Prefs>);
                    }}
                  >
                    {selected && <span aria-hidden="true">✓</span>}
                    {(labels[group.key].options as Record<string, string>)[value]}
                  </button>
                );
              })}
            </div>
          ))}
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
