import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { FormEvent } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchOverlay } from './SearchOverlay';

const searchForm = (onSubmit: (event: FormEvent) => void) => (
  <form role="search" onSubmit={onSubmit}>
    <input type="search" aria-label="Tìm thư" />
  </form>
);
const mount = (onSubmit = vi.fn()) =>
  render(
    <header className="session-bar">
      <SearchOverlay>{searchForm((event) => { event.preventDefault(); onSubmit(); })}</SearchOverlay>
    </header>,
  );

describe('SearchOverlay', () => {
  afterEach(cleanup);

  it('SPEC-5/AC-135 chỉ có icon tìm; bấm thì thanh tìm hiện trong thanh trên, ô nhập có tiêu điểm, nút đóng có tên "Đóng"', () => {
    mount();
    expect(screen.queryByRole('searchbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Tìm thư' }));
    expect(screen.getByRole('button', { name: 'Đóng' })).toBeTruthy();
    expect(document.querySelector('header .search-overlay')).not.toBeNull();
  });

  it('SPEC-5/AC-144 nút đóng và Esc (kể cả khi ô có chữ) đóng thanh tìm và trả tiêu điểm về icon tìm', () => {
    mount();
    const icon = screen.getByRole('button', { name: 'Tìm kiếm' });
    fireEvent.click(icon);
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(document.activeElement).toBe(icon);

    fireEvent.click(icon);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'kiem' } });
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(document.activeElement).toBe(icon);
  });

  it('SPEC-5/AC-144 Enter với từ khóa thì form của ứng dụng nhận submit rồi thanh tìm đóng; Enter với ô trống thì thanh tìm ở lại', () => {
    const onSubmit = vi.fn();
    mount(onSubmit);
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    fireEvent.submit(screen.getByRole('searchbox').closest('form')!);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('searchbox')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'kiem' } });
    fireEvent.submit(screen.getByRole('searchbox').closest('form')!);
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});
