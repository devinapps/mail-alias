import { Calendar, HardDrive, Mail, type LucideIcon } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import './ui.css';

// SPEC-5/R-17 (SRC-72#L20): cột icon chỉ có ba ứng dụng, icon lucide 24px, nhãn nhỏ bên dưới, tên khi di chuột.
// Không có landmark riêng: AppShell đặt nó trong <nav> của mình.
const apps: ReadonlyArray<{ to: string; label: string; Icon: LucideIcon; prefixes: readonly string[] }> = [
  { to: '/inbox', label: 'Hộp thư', Icon: Mail, prefixes: ['/inbox', '/mail'] },
  { to: '/calendar', label: 'Lịch', Icon: Calendar, prefixes: ['/calendar'] },
  { to: '/drive', label: 'Drive', Icon: HardDrive, prefixes: ['/drive'] },
];

const within = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function AppNav() {
  const { pathname } = useLocation();
  return (
    <div className="app-nav">
      {apps.map(({ to, label, Icon, prefixes }) => (
        <Link key={to} to={to} title={label} className="app-nav-item" aria-current={prefixes.some((prefix) => within(pathname, prefix)) ? 'page' : undefined}>
          <Icon size={24} aria-hidden="true" />
          <span className="app-nav-label">{label}</span>
        </Link>
      ))}
    </div>
  );
}
