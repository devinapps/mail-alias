import { type KeyboardEvent, type MouseEvent, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ResetNotices } from '../auth/ResetNotices';
import { SessionBar, ShellClaimContext } from '../auth/RequireSession';
import { sessionStore } from '../auth/session-store';
import { useStrings } from '../i18n';
import { AppNav } from './AppNav';
import './ui.css';

// SPEC-5/R-17 (SRC-72#L33, SRC-72#L35): cột menu ẩn hay hiện ở bề rộng lớn giữ khi đổi view hay đổi ứng dụng (mỗi ứng dụng dựng khung riêng),
// không giữ qua lần tải lại trang: trạng thái nằm trong bộ nhớ của trang. `focusMenuButton`: ngăn kéo vừa đóng thì nút ☰ (của khung mới nếu đã đổi ứng dụng) nhận tiêu điểm.
let menuHidden = false;
let focusMenuButton = false;
const listeners = new Set<() => void>();
export const appShellStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  get: () => menuHidden,
  toggle() {
    menuHidden = !menuHidden;
    for (const listener of listeners) listener();
  },
  reset() {
    menuHidden = false;
    focusMenuButton = false;
  },
};

// Từ 768px là ba cột; nhỏ hơn thì cột icon và cột menu nằm trong ngăn kéo (RZ-19).
const WIDE = '(min-width: 768px)';
const isWide = () => typeof window.matchMedia !== 'function' || window.matchMedia(WIDE).matches;
function useWide() {
  const [wide, setWide] = useState(isWide);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(WIDE);
    const onChange = () => setWide(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return wide;
}

interface AppShellProps {
  menuLabel: string;
  menu: ReactNode;
  search?: ReactNode;
  children: ReactNode;
}

// SPEC-5/R-17, T-02: khung ứng dụng ba cột (cột icon, cột menu, cột nội dung) dưới thanh phiên có ☰, logo, ô tìm của ứng dụng, nút tài khoản.
export function AppShell({ menuLabel, menu, search, children }: AppShellProps) {
  const claim = useContext(ShellClaimContext);
  // SPEC-5/R-18, SRC-79: nhãn cột ứng dụng theo ngôn ngữ.
  const apps = useStrings().drive.apps;
  useLayoutEffect(() => {
    claim(true);
    return () => claim(false);
  }, [claim]);
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const session = state.kind === 'active' ? state.session : undefined;
  const hidden = useSyncExternalStore(appShellStore.subscribe, appShellStore.get);
  const wide = useWide();
  const [drawer, setDrawer] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const drawerOpen = drawer && !wide;

  useEffect(() => {
    if (drawerOpen) panel.current?.focus();
    else if (focusMenuButton) {
      focusMenuButton = false;
      button.current?.focus();
    }
  }, [drawerOpen]);

  const close = () => {
    focusMenuButton = true;
    setDrawer(false);
  };
  // SPEC-5/R-17: ngăn kéo đóng khi chọn bất kỳ mục nào (ứng dụng, view, nút tạo); nút mở menu con (New của Drive) chưa phải lựa chọn.
  const onPanelClick = (event: MouseEvent) => {
    if (!drawerOpen) return;
    const item = (event.target as Element).closest('a, button');
    if (item !== null && !item.hasAttribute('aria-haspopup')) close();
  };
  const onPanelKeyDown = (event: KeyboardEvent) => {
    if (drawerOpen && event.key === 'Escape') close();
  };

  const showMenu = wide ? !hidden : drawerOpen;
  const menuButton = (
    <button
      ref={button}
      type="button"
      className="app-shell-toggle"
      aria-label="☰"
      aria-expanded={showMenu}
      onClick={() => (wide ? appShellStore.toggle() : setDrawer((open) => !open))}
    >
      <span aria-hidden="true">☰</span>
    </button>
  );

  return (
    <>
      {/* SPEC-5/AC-44: logo về trang chủ của vai trò. */}
      <SessionBar displayName={session?.displayName ?? ''} home={session?.role === 'admin' ? '/admin' : '/inbox'} menuButton={menuButton} search={search} />
      <div className="app-shell" data-menu={showMenu ? 'shown' : 'hidden'}>
        {drawerOpen && <div className="app-shell-overlay" data-testid="app-shell-overlay" onClick={close} />}
        <div
          ref={panel}
          className="app-shell-nav"
          data-drawer={drawerOpen ? 'open' : undefined}
          role={drawerOpen ? 'dialog' : undefined}
          aria-modal={drawerOpen ? true : undefined}
          aria-label={drawerOpen ? menuLabel : undefined}
          tabIndex={drawerOpen ? -1 : undefined}
          onClick={onPanelClick}
          onKeyDown={onPanelKeyDown}
        >
          <nav aria-label={apps} className="app-shell-rail">
            <AppNav />
          </nav>
          {showMenu && (
            <nav aria-label={menuLabel} className="app-shell-menu">
              {menu}
            </nav>
          )}
        </div>
        <div className="app-shell-content">
          {/* SPEC-5/R-17: khối thông báo đặt lại mật khẩu (SPEC-7/R-05) nằm đầu cột nội dung. */}
          <ResetNotices notices={session?.resetNotices ?? []} />
          {children}
        </div>
      </div>
    </>
  );
}
