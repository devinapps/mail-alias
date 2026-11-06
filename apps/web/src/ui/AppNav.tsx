import { Calendar, HardDrive, Mail, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import './ui.css';

// SRC-60#L22, SRC-60#L31: khung chung ba ứng dụng, mỗi mục có icon lucide-react. Không có landmark riêng: nơi dùng đặt nó trong <nav> của mình.
const apps: ReadonlyArray<{ to: string; label: string; Icon: LucideIcon; prefixes: readonly string[] }> = [
  { to: '/inbox', label: 'Hộp thư', Icon: Mail, prefixes: ['/inbox', '/mail'] },
  { to: '/calendar', label: 'Lịch', Icon: Calendar, prefixes: ['/calendar'] },
  { to: '/drive', label: 'Drive', Icon: HardDrive, prefixes: ['/drive'] },
];

const within = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

// SRC-60 (owner sau bản đầu): `children` là mục con của ứng dụng đang mở, hiện ngay dưới mục đó; ứng dụng khác chỉ có một dòng (thu gọn).
export function AppNav({ children }: { children?: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div className="app-nav">
      {apps.map(({ to, label, Icon, prefixes }) => {
        const current = prefixes.some((prefix) => within(pathname, prefix));
        return (
          <div key={to} className="app-nav-entry">
            <Link to={to} className="app-nav-item" aria-current={current ? 'page' : undefined}>
              <Icon size={18} aria-hidden="true" />
              {label}
            </Link>
            {current && children !== undefined && <div className="app-nav-sub">{children}</div>}
          </div>
        );
      })}
    </div>
  );
}
