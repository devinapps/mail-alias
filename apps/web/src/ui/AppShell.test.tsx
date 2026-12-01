import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter, Link } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { MailMenu } from '../mail/MailLayout';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppShell, appShellStore } from './AppShell';

// jsdom không nạp CSS: kích thước và màu kiểm qua luật CSS (e2e đo giá trị tính ra).
const uiCss = readFileSync(join(__dirname, 'ui.css'), 'utf8');
const tokensCss = readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
const rule = (css: string, selector: string): string => {
  const match = css.match(new RegExp(`^${selector.replace(/[.[\]()*:']/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'));
  if (match === null) throw new Error(`thiếu luật ${selector}`);
  return match[1]!;
};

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

  it('SPEC-5/AC-48 (phần shell, TK-32) thanh trên một hàng ở 1280: ☰, logo InApps, bộ chuyển ứng dụng có icon 18px, ô tìm, nút sáng/tối, nút tài khoản; dưới thanh trên là sidebar rồi vùng nội dung; không có cột icon', () => {
    setWidth(1280);
    open('/inbox');
    const bar = document.querySelector('header.session-bar') as HTMLElement;
    const order = Array.from(bar.querySelectorAll('button, a, input')).map((el) => el.getAttribute('aria-label') ?? el.querySelector('img')?.getAttribute('alt') ?? el.textContent);
    expect(order).toEqual(['☰', 'InApps', 'Hộp thư', 'Lịch', 'Drive', 'Tìm thư', 'Chế độ sáng/tối', 'NNguyen An▾']);
    const switcher = within(bar).getByRole('navigation', { name: 'Ứng dụng' });
    const apps = within(switcher).getAllByRole('link');
    expect(apps.map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['Hộp thư', 'page'],
      ['Lịch', null],
      ['Drive', null],
    ]);
    for (const a of apps) expect(a.querySelector('svg')?.getAttribute('width')).toBe('18');
    const menu = screen.getByRole('navigation', { name: 'Các danh sách thư' });
    expect(bar.contains(menu)).toBe(false);
    expect(within(menu).getAllByRole('link').map((a) => a.textContent)).toEqual(['Soạn thư', 'Inbox', 'Sent']);
    expect(bar.compareDocumentPosition(menu) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(menu.compareDocumentPosition(screen.getByRole('heading', { name: 'Inbox' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Bộ chuyển ứng dụng chỉ nằm ở thanh trên: không còn cột icon.
    expect(screen.getAllByRole('navigation', { name: 'Ứng dụng' })).toHaveLength(1);
    expect(document.querySelectorAll('header')).toHaveLength(1);
    // Kích thước theo token: sidebar 208px nền surface-muted (jsdom không nạp CSS).
    expect(rule(uiCss, '.app-shell')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(uiCss).toMatch(/grid-template-columns:\s*var\(--sidebar-width\)\s+minmax\(0,\s*1fr\)/);
    expect(uiCss).toMatch(/\.app-shell-menu\s*\{[^}]*background:\s*var\(--surface-muted\)/);
  });

  it('SPEC-5/AC-61 (phần shell, TK-32) alias ở /inbox 1280: sidebar có nút tạo "Soạn thư"; nền trang là token --page #f7f7f7', () => {
    setWidth(1280);
    open('/inbox');
    const menu = screen.getByRole('navigation', { name: 'Các danh sách thư' });
    expect(within(menu).getByRole('link', { name: 'Soạn thư' })).toBeTruthy();
    expect(tokensCss).toMatch(/:root\s*\{[^}]*--page:\s*#f7f7f7/);
    expect(rule(uiCss, '.app-shell-content')).toMatch(/background:\s*var\(--page\)/);
  });

  it('SPEC-5/AC-20 (phần shell, TK-32) bộ chuyển ứng dụng của admin: ba mục đầu mờ, "Quản trị" là mục cuối và đang mở ở /admin; có nút sáng/tối', () => {
    setWidth(1280);
    sessionStore.set({ ...alias, address: 'qt@example.test', displayName: 'Cường', role: 'admin' });
    const router = createMemoryRouter([{ path: '/admin/*', element: <AppShell menuLabel="Quản trị" menu={<span>menu</span>}>nội dung</AppShell> }], { initialEntries: ['/admin/accounts'] });
    render(<RouterProvider router={router} />);
    const apps = within(screen.getByRole('navigation', { name: 'Ứng dụng' })).getAllByRole('link');
    expect(apps.map((a) => [a.textContent, a.getAttribute('aria-current'), a.getAttribute('aria-disabled')])).toEqual([
      ['Hộp thư', null, 'true'],
      ['Lịch', null, 'true'],
      ['Drive', null, 'true'],
      ['Quản trị', 'page', null],
    ]);
    expect(screen.getByRole('button', { name: 'Chế độ sáng/tối' })).toBeTruthy();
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
