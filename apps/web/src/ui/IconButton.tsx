import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Button } from './Button';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  // Tên nút: trình đọc màn hình đọc (aria-label) và hiện khi di chuột (title).
  label: string;
  icon: ReactNode;
}

// SPEC-5/R-15: nút chỉ có icon; tên nằm ở aria-label và title.
export function IconButton({ label, icon, className, ...rest }: IconButtonProps) {
  return (
    <Button aria-label={label} title={label} className={['ui-icon-button', className].filter(Boolean).join(' ')} {...rest}>
      {icon}
    </Button>
  );
}
