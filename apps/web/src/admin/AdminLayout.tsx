import { ArrowRightLeft, CircleArrowUp, Megaphone, Scale, ScrollText, Server, Users } from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { useStrings } from '../i18n';
import { AppShell } from '../ui/AppShell';
import { ViewRow } from '../ui/ViewRow';
import './admin-layout.css';

// SPEC-6/R-01 (T-02, 4.0.0): bảy mục quản trị theo thứ tự (UI-02..UI-08): sidebar 208px từ 768px (icon 18px, nhãn bên phải), hàng chọn view cuộn ngang dưới 768px.
// Mục của trang đang mở là trang hiện tại (aria-current, nền accent-soft); trang ngoài bảy mục (Đổi mật khẩu, Lịch sử bảo mật) thì không mục nào là trang hiện tại.
export const CONVERSIONS_MENU_ENABLED = true;

function useAdminItems() {
  const admin = useStrings().admin;
  const all = [
    ['/admin/accounts', admin.accountsLink, Users],
    ['/admin/hubs', admin.hubsLink, Server],
    ['/admin/upgrades', admin.upgradesLink, CircleArrowUp],
    ['/admin/conversions', admin.conversionsLink, ArrowRightLeft],
    ['/admin/announcements', admin.announcementsLink, Megaphone],
    ['/admin/reconciliation', admin.reconciliationLink, Scale],
    ['/admin/audit', admin.auditLink, ScrollText],
  ] as const;
  return all.filter(([to]) => CONVERSIONS_MENU_ENABLED || to !== '/admin/conversions');
}

export function AdminMenu() {
  return (
    <>
      {useAdminItems().map(([to, label, Icon]) => (
        <NavLink key={to} to={to} className="admin-menu-item">
          <Icon size={18} aria-hidden="true" />
          {label}
        </NavLink>
      ))}
    </>
  );
}

// SPEC-6/R-01: mọi trang quản trị nằm trong shell chung (SPEC-5/R-17): thanh trên, sidebar từ 768px, hàng chọn view và thanh dưới dưới 768px; không ngăn kéo, không nút nổi.
export function AdminLayout() {
  const strings = useStrings();
  const items = useAdminItems();
  return (
    <AppShell menuLabel={strings.admin.title} menu={<AdminMenu />} viewRow={<ViewRow label={strings.admin.title} items={items.map(([to, label]) => ({ to, label }))} />}>
      <div className="admin-shell">
        <Outlet />
      </div>
    </AppShell>
  );
}
