import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { AppNav } from './AppNav';

function openAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <AppNav /> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

describe('AppNav', () => {
  afterEach(() => {
    cleanup();
    sessionStore.reset();
  });

  it('SPEC-5/AC-01 AppNav có ba mục Hộp thư, Lịch, Drive có icon; Hộp thư đang mở ở /inbox', () => {
    openAt('/inbox');
    const links = screen.getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Hộp thư', '/inbox'],
      ['Lịch', '/calendar'],
      ['Drive', '/drive'],
    ]);
    for (const link of links) expect(link.querySelector('svg')).not.toBeNull();
    expect(links.map((a) => a.getAttribute('aria-current'))).toEqual(['page', null, null]);
  });

  it('SPEC-5/AC-01 (hành vi phụ) mục đang mở theo ứng dụng: /mail/sent là Hộp thư, /calendar là Lịch, /drive/folders/x là Drive', () => {
    for (const [path, current] of [
      ['/mail/sent', 'Hộp thư'],
      ['/calendar', 'Lịch'],
      ['/drive/folders/x', 'Drive'],
    ]) {
      openAt(path);
      expect(
        screen
          .getAllByRole('link')
          .filter((a) => a.getAttribute('aria-current') === 'page')
          .map((a) => a.textContent),
      ).toEqual([current]);
      cleanup();
    }
  });

  it('SPEC-5/AC-130 (phần AppNav) phiên alias ở /change-password và /security-history: mục Thư là mục đang mở duy nhất', () => {
    sessionStore.set({ address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] });
    for (const path of ['/change-password', '/security-history']) {
      openAt(path);
      expect(
        screen
          .getAllByRole('link')
          .filter((a) => a.getAttribute('aria-current') === 'page')
          .map((a) => a.textContent),
      ).toEqual(['Hộp thư']);
      cleanup();
    }
  });

  it('SPEC-6/AC-173 (phần bộ chuyển ứng dụng) phiên admin ở /change-password và /security-history: "Quản trị" là mục đang mở, ba mục kia mờ và không phải mục đang mở', () => {
    sessionStore.set({ address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] });
    for (const path of ['/change-password', '/security-history']) {
      openAt(path);
      const items = Array.from(document.querySelectorAll('.app-nav-item'));
      expect(items.map((item) => [item.textContent, item.getAttribute('aria-current')])).toEqual([
        ['Hộp thư', null],
        ['Lịch', null],
        ['Drive', null],
        ['Quản trị', 'page'],
      ]);
      cleanup();
    }
  });

  it('SPEC-5/AC-02 (TK-42) mỗi mục có icon 18px trong ô .app-nav-icon (viên thuốc của thanh dưới nằm sau icon) rồi nhãn', () => {
    openAt('/inbox');
    for (const link of screen.getAllByRole('link')) {
      const icon = link.firstElementChild!;
      expect(icon.classList.contains('app-nav-icon')).toBe(true);
      expect(icon.querySelector('svg')?.getAttribute('width')).toBe('18');
      expect(link.lastElementChild?.classList.contains('app-nav-label')).toBe(true);
    }
  });
});
