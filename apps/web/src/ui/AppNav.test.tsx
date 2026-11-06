import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { AppNav } from './AppNav';

function openAt(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <AppNav /> }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

describe('AppNav', () => {
  afterEach(cleanup);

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
});
