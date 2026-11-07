import { Calendar, HardDrive, Mail, type LucideIcon } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { useStrings } from '../i18n';
import './ui.css';

// SPEC-5/R-17 (SRC-72#L20): cột icon chỉ có ba ứng dụng, icon lucide 24px, nhãn nhỏ bên dưới, tên khi di chuột.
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
  return (
    <div className="app-nav">
      {apps.map(({ to, key, Icon, prefixes }) => (
        <Link key={to} to={to} title={labels[key]} className="app-nav-item" aria-current={prefixes.some((prefix) => within(pathname, prefix)) ? 'page' : undefined}>
          <Icon size={24} aria-hidden="true" />
          <span className="app-nav-label">{labels[key]}</span>
        </Link>
      ))}
    </div>
  );
}
