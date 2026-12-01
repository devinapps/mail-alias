import { createContext, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { useStrings } from '../i18n';
import { AccountMenu } from './AccountMenu';
import { ResetNotices } from './ResetNotices';
import './session-bar.css';
import { logout, restoreSession, type Role, type Session, sessionStore } from './session-store';

// SPEC-1/R-14: tài khoản phải đổi mật khẩu vào màn hình đổi mật khẩu trước mọi việc khác.
export const homePath = (session: Session): string => (session.mustChangePassword ? '/change-password' : session.role === 'admin' ? '/admin' : '/inbox');

// Trạng thái phiên; chưa biết (vừa tải trang) thì hỏi máy chủ.
function useSessionState() {
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  useEffect(() => {
    if (state.kind === 'unknown') void restoreSession();
  }, [state.kind]);
  return state;
}

// Máy chủ không trả lời dùng được (mất kết nối, 5xx): không đẩy người dùng ra đăng nhập vì chưa biết họ còn phiên hay không.
function SessionUnavailable() {
  const strings = useStrings();
  return (
    <div role="alert">
      <p>{strings.sessionUnavailable.message}</p>
      <button type="button" onClick={() => void restoreSession()}>
        {strings.sessionUnavailable.retry}
      </button>
    </div>
  );
}

// SPEC-5/R-09 (0.8.0, SRC-50): logo InApps tải thẳng từ inapps.net, bấm về trang chủ của vai trò.
const LOGO_URL = 'https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg';

interface SessionBarProps {
  displayName: string;
  email?: string;
  home: string;
  menuButton?: ReactNode;
  appNav?: ReactNode;
  search?: ReactNode;
  themeToggle?: ReactNode;
}

// SPEC-5/R-17 (4.0.0): khung ứng dụng (AppShell) dựng thanh phiên của chính nó: ☰, logo, bộ chuyển ứng dụng, ô tìm của ứng dụng, nút sáng/tối, nút tài khoản.
// Thanh phiên của trang không có khung (đổi mật khẩu bắt buộc) chỉ có logo và nút tài khoản.
export function SessionBar({ displayName, email, home, menuButton, appNav, search, themeToggle }: SessionBarProps) {
  const strings = useStrings();
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [logoutPending, setLogoutPending] = useState(false);
  // Thành công: kho phiên bị xóa và route guard đưa về trang đăng nhập. Lỗi: thông báo ngay dưới thanh phiên.
  const onLogout = () => {
    setLogoutFailed(false);
    setLogoutPending(true);
    logout()
      .catch(() => setLogoutFailed(true))
      .finally(() => setLogoutPending(false));
  };
  return (
    <>
      <header className="session-bar">
        {menuButton}
        {/* SPEC-5/R-09 (SRC-73#L22; 4.0.0 SRC-150#L18): nút ☰ đứng đầu thanh, bên trái logo InApps. */}
        <Link data-session-part="brand" className="session-bar-brand" to={home}>
          <img src={LOGO_URL} alt="InApps" height={24} />
        </Link>
        {appNav}
        {search}
        <div className="session-bar-end">
          {themeToggle}
          {/* SPEC-5/R-09 (1.0.0): Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất nằm trong menu tài khoản. */}
          <AccountMenu displayName={displayName} email={email} logoutPending={logoutPending} onLogout={onLogout} />
        </div>
      </header>
      {logoutFailed && <p role="alert">{strings.logout.failed}</p>}
    </>
  );
}

// SPEC-1/R-16: alias vào trang của admin và ngược lại bị đưa về trang của chính vai trò mình. Máy chủ vẫn là nơi quyết định quyền (RolesGuard).
// SPEC-1/R-14: khi bắt buộc đổi mật khẩu chỉ còn đổi mật khẩu, đăng xuất và lịch sử bảo mật.
// SPEC-5/R-17: trang dùng khung ba cột báo cho guard; khi đó khung có thanh phiên và khối thông báo của mình, guard không dựng thêm.
export const ShellClaimContext = createContext<(claimed: boolean) => void>(() => undefined);

const MUST_CHANGE_PATHS = ['/change-password', '/security-history'];

export function RequireSession({ role }: { role?: Role }) {
  const strings = useStrings();
  const state = useSessionState();
  const { pathname, search } = useLocation();
  const [shellClaimed, setShellClaimed] = useState(false);

  if (state.kind === 'unknown') return <p role="status">{strings.loadingSession}</p>;
  if (state.kind === 'unavailable') return <SessionUnavailable />;
  // SPEC-6/R-26 (ASM-21): chưa đăng nhập mở /admin/* thì về đăng nhập, đăng nhập xong quay lại đúng đường đã mở.
  if (state.kind === 'anonymous') return <Navigate to="/login" replace state={pathname.startsWith('/admin/') ? { from: pathname + search } : undefined} />;
  if (state.session.mustChangePassword && !MUST_CHANGE_PATHS.includes(pathname)) return <Navigate to="/change-password" replace />;
  if (role && state.session.role !== role) return <Navigate to={homePath(state.session)} replace />;
  return (
    <ShellClaimContext value={setShellClaimed}>
      {!shellClaimed && <SessionBar displayName={state.session.displayName} email={state.session.address} home={state.session.role === 'admin' ? '/admin' : '/inbox'} />}
      {!shellClaimed && <ResetNotices notices={state.session.resetNotices} />}
      <Outlet />
    </ShellClaimContext>
  );
}

// Gốc `/`: tới trang của vai trò, hoặc về đăng nhập.
export function HomeRedirect() {
  const strings = useStrings();
  const state = useSessionState();

  if (state.kind === 'unknown') return <p role="status">{strings.loadingSession}</p>;
  if (state.kind === 'unavailable') return <SessionUnavailable />;
  return <Navigate to={state.kind === 'active' ? homePath(state.session) : '/login'} replace />;
}

// Trang công khai (đăng nhập): đã có phiên thì không hiện lại, đưa tới trang của vai trò.
// SPEC-6/R-26: có đường đã mở trước khi đăng nhập thì quay lại đó; guard của đường ấy vẫn xét vai trò và đổi mật khẩu.
export function RedirectIfSignedIn({ children }: { children: React.ReactNode }) {
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const from = (useLocation().state as { from?: unknown } | null)?.from;
  if (state.kind !== 'active') return children;
  return <Navigate to={typeof from === 'string' ? from : homePath(state.session)} replace />;
}
