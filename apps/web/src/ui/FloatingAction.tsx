import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { IconButton } from './IconButton';
import './ui.css';

interface FloatingActionProps {
  label: string;
  icon: ReactNode;
  // Có `to` thì là liên kết (Soạn thư); không thì là nút (mở form).
  to?: string;
  onClick?: () => void;
}

// SPEC-5/R-22 (RZ-25): nút tạo tròn nổi ở góc phải dưới, trên thanh dưới 56px cách 16px; tên theo ngôn ngữ ở aria-label.
// Do ứng dụng truyền qua `bottomActions` của AppShell, chỉ hiện dưới 768px.
export function FloatingAction({ label, icon, to, onClick }: FloatingActionProps) {
  if (to !== undefined)
    return (
      <Link to={to} aria-label={label} title={label} className="floating-action">
        {icon}
      </Link>
    );
  return <IconButton label={label} icon={icon} className="floating-action" onClick={onClick} />;
}
