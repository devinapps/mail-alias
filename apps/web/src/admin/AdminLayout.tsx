import { NavLink, Outlet } from 'react-router';
import { useStrings } from '../i18n';
import { AppShell } from '../ui/AppShell';
import './admin-layout.css';

// SPEC-6/R-01 (T-02): menu quản trị bảy mục theo thứ tự; mục của trang đang mở là trang hiện tại (aria-current, nền accent-soft).
// Tạm tắt: mục "Chuyển nhân viên thành alias" bị ẩn khỏi menu (route vẫn còn). Đổi thành true để bật lại.
export const CONVERSIONS_MENU_ENABLED = false;

export function AdminMenu() {
  const admin = useStrings().admin;
  const all = [
    ['/admin/accounts', admin.accountsLink],
    ['/admin/hubs', admin.hubsLink],
    ['/admin/upgrades', admin.upgradesLink],
    ['/admin/conversions', admin.conversionsLink],
    ['/admin/announcements', admin.announcementsLink],
    ['/admin/reconciliation', admin.reconciliationLink],
    ['/admin/audit', admin.auditLink],
  ] as const;
  const items = all.filter(([to]) => CONVERSIONS_MENU_ENABLED || to !== '/admin/conversions');
  return (
    <>
      {items.map(([to, label]) => (
        <NavLink key={to} to={to} className="admin-menu-item">
          {label}
        </NavLink>
      ))}
    </>
  );
}

// SPEC-6/R-01: mọi trang quản trị nằm trong shell chung (thanh phiên, cột icon, cột menu; ngăn kéo ☰ dưới 768px).
export function AdminLayout() {
  const strings = useStrings();
  return (
    <AppShell menuLabel={strings.admin.title} menu={<AdminMenu />}>
      <div className="admin-shell">
        <Outlet />
      </div>
    </AppShell>
  );
}
