import { Calendar, HardDrive, Mail, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useId, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router';
import { sessionStore } from '../auth/session-store';
import { useStrings } from '../i18n';
import './ui.css';

// SPEC-5/R-17 (SRC-149#L61): bộ chuyển ứng dụng ở thanh trên, icon lucide 18px với nhãn bên phải, tên khi di chuột; mục đang mở nền accent-soft.
// Không có landmark riêng: AppShell đặt nó trong <nav> của mình.
const apps: ReadonlyArray<{ to: string; key: 'mail' | 'calendar' | 'drive'; Icon: LucideIcon; prefixes: readonly string[] }> = [
  { to: '/inbox', key: 'mail', Icon: Mail, prefixes: ['/inbox', '/mail'] },
  { to: '/calendar', key: 'calendar', Icon: Calendar, prefixes: ['/calendar'] },
  { to: '/drive', key: 'drive', Icon: HardDrive, prefixes: ['/drive'] },
];

const within = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function AppNav() {
  const { pathname } = useLocation();
  const labels = useStrings().nav;
  const state = useSyncExternalStore(sessionStore.subscribe, sessionStore.get);
  const isAdmin = state.kind === 'active' && state.session.role === 'admin';
  const hintId = useId();

  // SPEC-6/R-01: phiên admin thấy cả bốn icon; Hộp thư, Lịch, Drive mờ, không mở trang nào, vẫn nhận focus, chú thích UI-64 khi rê chuột hay focus.
  if (isAdmin) {
    return (
      <div className="app-nav">
        {apps.map(({ to, key, Icon }) => (
          <span key={to} role="link" tabIndex={0} aria-disabled="true" aria-describedby={hintId} className="app-nav-item app-nav-item-disabled">
            <Icon size={18} aria-hidden="true" />
            <span className="app-nav-label">{labels[key]}</span>
          </span>
        ))}
        <span id={hintId} role="tooltip" className="app-nav-note">
          {labels.adminNoApps}
        </span>
        {/* SPEC-6/R-12: icon "Quản trị" mở /admin/accounts; là mục đang mở khi ở trang quản trị. */}
        <Link to="/admin/accounts" title={labels.admin} className="app-nav-item" aria-current={within(pathname, '/admin') ? 'page' : undefined}>
          <ShieldCheck size={18} aria-hidden="true" />
          <span className="app-nav-label">{labels.admin}</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="app-nav">
      {apps.map(({ to, key, Icon, prefixes }) => (
        <Link key={to} to={to} title={labels[key]} className="app-nav-item" aria-current={prefixes.some((prefix) => within(pathname, prefix)) ? 'page' : undefined}>
          <Icon size={18} aria-hidden="true" />
          <span className="app-nav-label">{labels[key]}</span>
        </Link>
      ))}
    </div>
  );
}
