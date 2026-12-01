import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ResetNotices } from '../auth/ResetNotices';
import { SessionBar, ShellClaimContext } from '../auth/RequireSession';
import { sessionStore } from '../auth/session-store';
import { useStrings } from '../i18n';
import { AppNav } from './AppNav';
import { SearchOverlay } from './SearchOverlay';
import { ThemeToggle } from './ThemeToggle';
import './ui.css';

// SPEC-5/R-17 (SRC-72#L33, SRC-72#L35): cột menu ẩn hay hiện ở bề rộng lớn giữ khi đổi view hay đổi ứng dụng (mỗi ứng dụng dựng khung riêng),
// không giữ qua lần tải lại trang: trạng thái nằm trong bộ nhớ của trang.
let menuHidden = false;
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
    for (const listener of listeners) listener();
  },
};

// Từ 768px: thanh trên có bộ chuyển ứng dụng và nút sáng/tối, sidebar 208px, vùng nội dung (RZ-19, SRC-149#L61, SRC-149#L62).
// Nhỏ hơn 768px (bố cục 375, TK-38): không sidebar, ngăn kéo hay ☰; thanh trên chỉ logo, icon tìm, nút tài khoản; thanh dưới bốn mục (RZ-19, SRC-149#L63).
const WIDE = '(min-width: 768px)';
const isWide = () => typeof window.matchMedia !== 'function' || window.matchMedia(WIDE).matches;
function useWide() {
  const [wide, setWide] = useState(isWide);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(WIDE);
    const onChange = () => {
      setWide(query.matches);
      // SPEC-5/R-17: xuống dưới 768px thì bỏ trạng thái ẩn, giãn lại thì sidebar hiện (không giữ qua đổi bề rộng).
      if (!query.matches) appShellStore.reset();
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return wide;
}

// SPEC-7/R-05 0.7.0 (SRC-153#L18): dưới 768px khung đọc thư phủ toàn màn hình, khối thông báo đặt lại mật khẩu nằm ngay dưới thanh thao tác của khung đọc
// chứ không ở đầu cột nội dung. Khung đọc dựng <ShellNotices /> dưới thanh thao tác; AppShell thôi dựng khối của mình trong lúc đó để không nhân đôi.
const ShellNoticesContext = createContext<{ wide: boolean; claim: (claimed: boolean) => void } | null>(null);
export function ShellNotices() {
  const shell = useContext(ShellNoticesContext);
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const own = shell !== null && !shell.wide;
  const claim = shell?.claim;
  useLayoutEffect(() => {
    if (!own || !claim) return;
    claim(true);
    return () => claim(false);
  }, [own, claim]);
  return own && state.kind === 'active' ? <ResetNotices notices={state.session.resetNotices ?? []} /> : null;
}

interface AppShellProps {
  menuLabel: string;
  menu: ReactNode;
  search?: ReactNode;
  // SPEC-5/R-22 (RZ-25): dưới 768px, nút tạo nổi (FloatingAction) và hàng chọn view (ViewRow) do từng ứng dụng truyền.
  bottomActions?: ReactNode;
  viewRow?: ReactNode;
  // SPEC-5/R-01, R-22: ẩn cả thanh dưới lẫn nút nổi khi nội dung phủ toàn màn hình hay ở màn soạn thư.
  hideBottom?: boolean;
  children: ReactNode;
}

// SPEC-5/R-17, T-02 (4.0.0): khung ứng dụng dưới thanh trên 52px. Từ 768px: ☰ (chỉ khi có sidebar), logo, bộ chuyển ứng dụng, ô tìm, nút sáng/tối, nút tài khoản, rồi sidebar và vùng nội dung.
// Dưới 768px: logo, icon tìm (khi ứng dụng có ô tìm), nút tài khoản; hàng chọn view, vùng nội dung, thanh dưới và nút nổi.
export function AppShell({ menuLabel, menu, search, bottomActions, viewRow, hideBottom, children }: AppShellProps) {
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
  const [noticesClaimed, setNoticesClaimed] = useState(false);
  const noticesContext = useMemo(() => ({ wide, claim: setNoticesClaimed }), [wide]);

  const showMenu = Boolean(menu) && wide && !hidden;
  // SPEC-5/R-17: ☰ chỉ ở từ 768px trong khung có sidebar.
  const menuButton = wide && Boolean(menu) && (
    <button type="button" className="app-shell-toggle" aria-label="☰" aria-expanded={showMenu} onClick={() => appShellStore.toggle()}>
      <span aria-hidden="true">☰</span>
    </button>
  );
  // SPEC-5/R-22 (RZ-19): đệm đáy cho vùng nội dung để thanh dưới và nút nổi không che dòng cuối.
  const bottom = wide || hideBottom ? undefined : bottomActions ? 'fab' : 'nav';

  return (
    <>
      {/* SPEC-5/AC-44: logo về trang chủ của vai trò. */}
      <SessionBar
        displayName={session?.displayName ?? ''}
        email={session?.address}
        home={session?.role === 'admin' ? '/admin' : '/inbox'}
        menuButton={menuButton}
        appNav={
          wide && (
            <nav aria-label={apps} className="app-shell-switcher">
              <AppNav />
            </nav>
          )
        }
        // SPEC-5/R-17: dưới 768px ô tìm là icon mở thanh tìm phủ thanh trên (RZ-09).
        search={wide ? search : search && <SearchOverlay>{search}</SearchOverlay>}
        // SPEC-5/R-17 (RZ-24): nút sáng/tối chỉ ở từ 768px; dưới 768px đổi ở nhóm "Giao diện" của menu tài khoản.
        themeToggle={wide && <ThemeToggle />}
      />
      <div className="app-shell" data-menu={showMenu ? 'shown' : 'hidden'}>
        {!wide && viewRow}
        {showMenu && (
          <nav aria-label={menuLabel} className="app-shell-menu">
            {menu}
          </nav>
        )}
        <div className="app-shell-content" data-bottom={bottom}>
          {/* SPEC-5/R-17: khối thông báo đặt lại mật khẩu (SPEC-7/R-05) nằm đầu cột nội dung. */}
          {!noticesClaimed && <ResetNotices notices={session?.resetNotices ?? []} />}
          <ShellNoticesContext.Provider value={noticesContext}>{children}</ShellNoticesContext.Provider>
        </div>
        {!wide && !hideBottom && (
          <>
            {bottomActions}
            <nav aria-label={apps} className="app-bottom-nav">
              <AppNav />
            </nav>
          </>
        )}
      </div>
    </>
  );
}
