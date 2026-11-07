import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter, Link } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { MailMenu } from '../mail/MailLayout';
import { AppShell, appShellStore } from './AppShell';

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

// Khung thử: Hộp thư có ô tìm và menu (nút tạo, view); Lịch không có ô tìm.
const mailMenu = (
  <>
    <Link to="/mail/compose">Soạn thư</Link>
    <Link to="/inbox">Inbox</Link>
    <Link to="/mail/sent">Sent</Link>
  </>
);
const shellRoutes = [
  {
    path: '/inbox',
    element: (
      <AppShell menuLabel="Các danh sách thư" menu={mailMenu} search={<input type="search" aria-label="Tìm thư" />}>
        <h2>Inbox</h2>
      </AppShell>
    ),
  },
  {
    path: '/mail/:view',
    element: (
      <AppShell menuLabel="Các danh sách thư" menu={mailMenu} search={<input type="search" aria-label="Tìm thư" />}>
        <h2>Khác</h2>
      </AppShell>
    ),
  },
  {
    path: '/calendar',
    element: (
      <AppShell menuLabel="Lịch" menu={<button type="button">Tạo sự kiện</button>}>
        <h2>Lịch tuần</h2>
      </AppShell>
    ),
  },
];

const open = (path: string) => {
  const router = createMemoryRouter(shellRoutes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
};

// Bề rộng: jsdom không có CSS; khung đọc matchMedia('(min-width: 768px)').
const setWidth = (width: number) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width >= 768,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

const menuButton = () => screen.getByRole('button', { name: '☰' });

describe('AppShell', () => {
  beforeEach(() => {
    sessionStore.reset();
    sessionStore.set(alias);
    appShellStore.reset();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-5/AC-48 thanh trên một hàng: logo InApps, ☰, ô tìm, nút tài khoản; cột icon ba ứng dụng có icon và tên khi di chuột; cột menu; cột nội dung', () => {
    setWidth(1280);
    open('/inbox');
    const bar = document.querySelector('header.session-bar') as HTMLElement;
    const order = Array.from(bar.querySelectorAll('button, a, input')).map((el) => el.getAttribute('aria-label') ?? el.querySelector('img')?.getAttribute('alt') ?? el.textContent);
    expect(order).toEqual(['InApps', '☰', 'Tìm thư', 'Nguyen An▾']);
    const rail = screen.getByRole('navigation', { name: 'Ứng dụng' });
    const apps = within(rail).getAllByRole('link');
    expect(apps.map((a) => [a.textContent, a.getAttribute('title'), a.getAttribute('aria-current')])).toEqual([
      ['Hộp thư', 'Hộp thư', 'page'],
      ['Lịch', 'Lịch', null],
      ['Drive', 'Drive', null],
    ]);
    for (const a of apps) expect(a.querySelector('svg')?.getAttribute('width')).toBe('24');
    const menu = screen.getByRole('navigation', { name: 'Các danh sách thư' });
    expect(within(menu).getAllByRole('link').map((a) => a.textContent)).toEqual(['Soạn thư', 'Inbox', 'Sent']);
    expect(rail.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(menu.compareDocumentPosition(screen.getByRole('heading', { name: 'Inbox' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelectorAll('header')).toHaveLength(1);
  });

  it('SPEC-5/AC-50 ở 1280 bấm ☰ thì cột menu ẩn, cột icon và nội dung vẫn còn; bấm lần nữa hiện lại', () => {
    setWidth(1280);
    open('/inbox');
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(menuButton());
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('navigation', { name: 'Các danh sách thư' })).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Ứng dụng' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Inbox' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(menuButton());
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Các danh sách thư' })).toBeTruthy();
  });

  it('SPEC-5/AC-54 cột menu đã ẩn vẫn ẩn sau khi đổi view và đổi ứng dụng; aria-expanded="false"', async () => {
    setWidth(1280);
    const router = open('/inbox');
    fireEvent.click(menuButton());
    await act(async () => {
      await router.navigate('/mail/sent');
    });
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      await router.navigate('/calendar');
    });
    await screen.findByRole('heading', { name: 'Lịch tuần' });
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('navigation', { name: 'Lịch' })).toBeNull();
  });

  it('SPEC-5/AC-53 Lịch: thanh trên không có ô tìm ở 1280 và 375', () => {
    for (const width of [1280, 375]) {
      setWidth(width);
      open('/calendar');
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(menuButton()).toBeTruthy();
      cleanup();
    }
  });

  it('SPEC-5/AC-55 ở 375 ☰ mở ngăn kéo (tiêu điểm vào, aria-expanded="true"); Escape, lớp phủ, nút tạo, icon Lịch đều đóng và trả tiêu điểm về ☰', async () => {
    setWidth(375);
    const router = open('/inbox');
    expect(menuButton().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(menuButton());
    const drawer = screen.getByRole('dialog');
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(drawer, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuButton());

    fireEvent.click(menuButton());
    fireEvent.click(screen.getByTestId('app-shell-overlay'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuButton());

    fireEvent.click(menuButton());
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Soạn thư' }));
    });
    expect(router.state.location.pathname).toBe('/mail/compose');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuButton());

    fireEvent.click(menuButton());
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Lịch' }));
    });
    await screen.findByRole('heading', { name: 'Lịch tuần' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it('SPEC-5/AC-52 ở 375 ngăn kéo có ba ứng dụng và menu của Hộp thư; bấm "Sent" thì ngăn kéo đóng và sang Sent', async () => {
    setWidth(375);
    const router = open('/inbox');
    fireEvent.click(menuButton());
    const drawer = screen.getByRole('dialog');
    expect(within(within(drawer).getByRole('navigation', { name: 'Ứng dụng' })).getAllByRole('link').map((a) => a.textContent)).toEqual(['Hộp thư', 'Lịch', 'Drive']);
    expect(within(within(drawer).getByRole('navigation', { name: 'Các danh sách thư' })).getAllByRole('link').map((a) => a.textContent)).toEqual(['Soạn thư', 'Inbox', 'Sent']);
    await act(async () => {
      fireEvent.click(within(drawer).getByRole('link', { name: 'Sent' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.state.location.pathname).toBe('/mail/sent');
  });

  it('SPEC-5/AC-49 nút tạo "Soạn thư" dùng lớp nút tạo chung (viên thuốc) với icon "+" đứng trước chữ (SRC-73)', () => {
    const router = createMemoryRouter([{ path: '/inbox', element: <MailMenu /> }], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    const compose = screen.getByRole('link', { name: 'Soạn thư' });
    expect(compose.classList.contains('app-create')).toBe(true);
    expect(compose.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(compose.firstElementChild?.classList.contains('lucide-plus')).toBe(true);
  });
});
