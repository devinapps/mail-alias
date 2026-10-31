import { useEffect, useState, useSyncExternalStore } from 'react';
import { Navigate, Outlet } from 'react-router';
import { strings } from '../i18n/vi';
import { logout, restoreSession, type Role, sessionStore } from './session-store';

export const homePath = (role: Role): string => (role === 'admin' ? '/admin' : '/inbox');

const useSessionState = () => useSyncExternalStore(sessionStore.subscribe, sessionStore.get);

function LogoutButton() {
  const [failed, setFailed] = useState(false);
  const onClick = () => {
    setFailed(false);
    // Thành công: kho phiên bị xóa và route guard đưa về trang đăng nhập.
    logout().catch(() => setFailed(true));
  };
  return (
    <>
      <button type="button" onClick={onClick}>
        {strings.logout.button}
      </button>
      {failed && <p role="alert">{strings.logout.failed}</p>}
    </>
  );
}

// SPEC-1/R-16: alias vào trang của admin và ngược lại bị đưa về trang của chính vai trò mình. Máy chủ vẫn là nơi quyết định quyền (RolesGuard).
export function RequireSession({ role }: { role: Role }) {
  const state = useSessionState();
  useEffect(() => {
    if (state.kind === 'unknown') void restoreSession();
  }, [state.kind]);

  if (state.kind === 'unknown') return <p role="status">{strings.loadingSession}</p>;
  if (state.kind === 'anonymous') return <Navigate to="/login" replace />;
  if (state.session.role !== role) return <Navigate to={homePath(state.session.role)} replace />;
  return (
    <>
      <header>
        <span>{state.session.displayName}</span>
        <LogoutButton />
      </header>
      <Outlet />
    </>
  );
}

// Gốc `/`: tới trang của vai trò, hoặc về đăng nhập.
export function HomeRedirect() {
  const state = useSessionState();
  useEffect(() => {
    if (state.kind === 'unknown') void restoreSession();
  }, [state.kind]);

  if (state.kind === 'unknown') return <p role="status">{strings.loadingSession}</p>;
  return <Navigate to={state.kind === 'active' ? homePath(state.session.role) : '/login'} replace />;
}

// Trang công khai (đăng nhập): đã có phiên thì không hiện lại, đưa tới trang của vai trò.
export function RedirectIfSignedIn({ children }: { children: React.ReactNode }) {
  const state = useSessionState();
  return state.kind === 'active' ? <Navigate to={homePath(state.session.role)} replace /> : children;
}
