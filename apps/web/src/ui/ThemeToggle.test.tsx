import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountMenu } from '../auth/AccountMenu';
import { preferencesStore } from './preferences';
import { ThemeToggle } from './ThemeToggle';

const machine = (dark: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-color-scheme: dark') ? dark : true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
const toggle = () => screen.getByRole('button', { name: 'Chế độ sáng/tối' });
const theme = () => document.documentElement.getAttribute('data-theme');
const checkedTheme = () => {
  fireEvent.click(screen.getByRole('button', { name: /Nguyen An/ }));
  const items = within(screen.getByRole('group', { name: 'Giao diện' })).getAllByRole('menuitemradio');
  const checked = items.filter((item) => item.getAttribute('aria-checked') === 'true').map((item) => item.textContent);
  fireEvent.click(screen.getByRole('button', { name: /Nguyen An/ }));
  return checked;
};

describe('ThemeToggle', () => {
  beforeEach(() => {
    localStorage.clear();
    preferencesStore.reset();
    machine(true);
    render(
      <MemoryRouter>
        <ThemeToggle />
        <AccountMenu displayName="Nguyen An" logoutPending={false} onLogout={() => undefined} />
      </MemoryRouter>,
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
    preferencesStore.reset();
  });

  it('SPEC-5/AC-127 máy tối, Theo hệ thống: bấm nút thì ghi lựa chọn cố định Sáng (menu đánh dấu "Sáng"), tải lại vẫn sáng; bấm lần nữa thì Tối (menu đánh dấu "Tối")', () => {
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(theme()).toBeNull();
    fireEvent.click(toggle());
    expect(theme()).toBe('light');
    expect(JSON.parse(localStorage.getItem('mailalias.prefs')!)).toMatchObject({ theme: 'light' });
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(checkedTheme()).toEqual(['✓Sáng']);
    // Tải lại trang: đọc lại lựa chọn đã lưu.
    preferencesStore.reset();
    expect(theme()).toBe('light');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle());
    expect(theme()).toBe('dark');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(checkedTheme()).toEqual(['✓Tối']);
  });

  it('SPEC-5/AC-127 (RZ-24) máy sáng, Theo hệ thống: bấm lần đầu thì Tối (lật theo giá trị hiệu lực)', () => {
    cleanup();
    machine(false);
    render(<ThemeToggle />);
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle());
    expect(theme()).toBe('dark');
  });
});
