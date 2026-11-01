import type { ButtonHTMLAttributes } from 'react';
import './ui.css';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary';
}

// PLAN-6/CMP-02: nút dùng chung; mặc định type="button" để không vô tình gửi form.
export function Button({ variant = 'secondary', type = 'button', className, ...rest }: ButtonProps) {
  return <button type={type} data-variant={variant} className={['ui-button', className].filter(Boolean).join(' ')} {...rest} />;
}
