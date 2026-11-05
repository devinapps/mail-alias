import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import { strings } from '../i18n/vi';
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
  return (
    <div role="alert">
      <p>{strings.sessionUnavailable.message}</p>
      <button type="button" onClick={() => void restoreSession()}>
        {strings.sessionUnavailable.retry}
      </button>
    </div>
  );
}

function LogoutButton({ onFailed }: { onFailed: (failed: boolean) => void }) {
  const [pending, setPending] = useState(false);
  const onClick = () => {
    onFailed(false);
    setPending(true);
    // Thành công: kho phiên bị xóa và route guard đưa về trang đăng nhập.
    logout()
      .catch(() => onFailed(true))
      .finally(() => setPending(false));
  };
  return (
    <button type="button" data-session-part="logout" className="session-bar-logout" onClick={onClick} disabled={pending}>
      {strings.logout.button}
    </button>
  );
}

// SPEC-5/R-09: thanh phiên ở đầu mọi màn hình sau đăng nhập; thông báo đăng xuất lỗi nằm ngay dưới thanh.
// SPEC-5/R-09 (0.8.0, SRC-50): logo InApps tải thẳng từ inapps.net, bấm về trang chủ của vai trò.
const LOGO_URL = 'https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg';

function SessionBar({ displayName, home }: { displayName: string; home: string }) {
  const [logoutFailed, setLogoutFailed] = useState(false);
  return (
    <>
      <header className="session-bar">
        <Link data-session-part="brand" className="session-bar-brand" to={home}>
          <img src={LOGO_URL} alt="InApps" height={24} />
        </Link>
        <span data-session-part="name" className="session-bar-name" title={displayName}>
          {displayName}
        </span>
        <Link data-session-part="history" className="session-bar-link" to="/security-history">
          {strings.securityHistory.link}
        </Link>
        <LogoutButton onFailed={setLogoutFailed} />
      </header>
      {logoutFailed && <p role="alert">{strings.logout.failed}</p>}
    </>
  );
}

// SPEC-1/R-16: alias vào trang của admin và ngược lại bị đưa về trang của chính vai trò mình. Máy chủ vẫn là nơi quyết định quyền (RolesGuard).
// SPEC-1/R-14: khi bắt buộc đổi mật khẩu chỉ còn đổi mật khẩu, đăng xuất và lịch sử bảo mật.
const MUST_CHANGE_PATHS = ['/change-password', '/security-history'];

export function RequireSession({ role }: { role?: Role }) {
  const state = useSessionState();
  const { pathname } = useLocation();

  if (state.kind === 'unknown') return <p role="status">{strings.loadingSession}</p>;
  if (state.kind === 'unavailable') return <SessionUnavailable />;
  if (state.kind === 'anonymous') return <Navigate to="/login" replace />;
  if (state.session.mustChangePassword && !MUST_CHANGE_PATHS.includes(pathname)) return <Navigate to="/change-password" replace />;
  if (role && state.session.role !== role) return <Navigate to={homePath(state.session)} replace />;
  return (
    <>
      <SessionBar displayName={state.session.displayName} home={state.session.role === 'admin' ? '/admin' : '/inbox'} />
      <ResetNotices notices={state.session.resetNotices} />
      <Outlet />
    </>
  );
}

// Gốc `/`: tới trang của vai trò, hoặc về đăng nhập.
export function HomeRedirect() {
  const state = useSessionState();

  if (state.kind === 'unknown') return <p role="status">{strings.loadingSession}</p>;
  if (state.kind === 'unavailable') return <SessionUnavailable />;
  return <Navigate to={state.kind === 'active' ? homePath(state.session) : '/login'} replace />;
}

// Trang công khai (đăng nhập): đã có phiên thì không hiện lại, đưa tới trang của vai trò.
export function RedirectIfSignedIn({ children }: { children: React.ReactNode }) {
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  return state.kind === 'active' ? <Navigate to={homePath(state.session)} replace /> : children;
}
