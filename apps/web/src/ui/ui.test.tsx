import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { ErrorBanner } from './ErrorBanner';
import { Skeleton } from './Skeleton';

// PLAN-6/TK-02, PLAN-6/CMP-02, SPEC-5/R-02: thành phần dùng chung cho trạng thái đang tải, rỗng và lỗi.
describe('thành phần dùng chung (PLAN-6/CMP-02)', () => {
  // vitest chạy không bật globals nên Testing Library không tự dọn DOM giữa các test.
  afterEach(cleanup);

  it('PLAN-6/CMP-02 Skeleton hiện đúng 5 dòng mặc định, ẩn với trình đọc màn hình và có chữ báo đang tải', () => {
    const { container } = render(<Skeleton label="Đang tải…" />);
    expect(container.querySelectorAll('[data-skeleton-row]')).toHaveLength(5);
    expect(container.querySelector('[data-skeleton-row]')?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Đang tải…');
  });

  it('PLAN-6/CMP-02 Skeleton nhận số dòng khác', () => {
    const { container } = render(<Skeleton label="Đang tải…" rows={3} />);
    expect(container.querySelectorAll('[data-skeleton-row]')).toHaveLength(3);
  });

  it('PLAN-6/CMP-02 EmptyState hiện câu giải thích và không có nút nào', () => {
    render(<EmptyState message="Bạn chưa gửi thư nào." />);
    expect(screen.getByText('Bạn chưa gửi thư nào.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('PLAN-6/CMP-02 ErrorBanner là alert, có nút Thử lại gọi onRetry', () => {
    const onRetry = vi.fn();
    render(<ErrorBanner message="Chưa tải được." retryLabel="Try again" onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toContain('Chưa tải được.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('PLAN-6/CMP-02 ErrorBanner không có nút khi không truyền onRetry', () => {
    render(<ErrorBanner message="Chưa tải được." />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('PLAN-6/CMP-02 Button mặc định type=button, có biến thể và nhận disabled', () => {
    const { rerender } = render(<Button>Load more</Button>);
    const button = screen.getByRole('button', { name: 'Load more' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('data-variant')).toBe('secondary');
    rerender(<Button variant="primary" disabled>Load more</Button>);
    expect((screen.getByRole('button', { name: 'Load more' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Load more' }).getAttribute('data-variant')).toBe('primary');
  });
});
