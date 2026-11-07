import { NavLink, Outlet, useLocation } from 'react-router';
import { useStrings } from '../i18n';
import './admin-layout.css';

// SPEC-6/R-01: điều hướng quản trị trên mọi trang con; trang chủ /admin dùng ba thẻ lớn (AdminPage) thay cho thanh này.
export function AdminLayout() {
  const strings = useStrings();
  const { pathname } = useLocation();
  return (
    <div className="admin-shell">
      {pathname !== '/admin' && (
        <nav aria-label={strings.admin.title} className="admin-nav">
          <NavLink to="/admin/accounts">{strings.admin.accountsLink}</NavLink>
          <NavLink to="/admin/hubs">{strings.admin.hubsLink}</NavLink>
          <NavLink to="/admin/audit">{strings.admin.auditLink}</NavLink>
        </nav>
      )}
      <Outlet />
    </div>
  );
}
