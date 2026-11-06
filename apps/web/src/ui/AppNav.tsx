import { Calendar, HardDrive, Mail, type LucideIcon } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import './ui.css';

// SRC-60#L22, SRC-60#L31: khung chung ba ứng dụng, mỗi mục có icon lucide-react. Không có landmark riêng: nơi dùng đặt nó trong <nav> của mình.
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
        <Link
          key={to}
          to={to}
          className="app-nav-item"
          aria-current={prefixes.some((prefix) => within(pathname, prefix)) ? 'page' : undefined}
        >
          <Icon size={18} aria-hidden="true" />
          {label}
        </Link>
      ))}
    </div>
  );
}
