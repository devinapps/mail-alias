import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { mailRoutes } from '../mail/mail-routes';
import { routes } from '../routes';
import { appShellStore } from '../ui/AppShell';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Bề rộng: jsdom không có CSS; khung đọc matchMedia('(min-width: 768px)').
const setWidth = (width: number) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

// SPEC-6/R-01: sáu mục (tạm ẩn Chuyển nhân viên thành alias) menu quản trị theo thứ tự (UI-02..UI-08).
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const HINT = 'Tài khoản admin không có hộp thư, lịch hay Drive.';
const appsNav = () => screen.getByRole('navigation', { name: strings.drive.apps });
const adminMenu = () => screen.getByRole('navigation', { name: 'Quản trị' });
const adminCalls = (fetchMock: ReturnType<typeof vi.fn>, prefix = '/api/admin') => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname.startsWith(prefix));

// PLAN-7/TK-11, SPEC-6/R-01, R-12, R-26: khung quản trị 3.0.0 trong AppShell.
describe('khung quản trị (PLAN-7/TK-11)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const open = (path: string) => {
    const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
    const view = render(<RouterProvider router={router} />);
    return { router, ...view };
  };

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/admin/accounts') return respond(200, { items: [], total: 0 });
      if (url.pathname === '/api/admin/hubs') return respond(200, { items: [] });
      if (url.pathname === '/api/admin/audit') return respond(200, []);
      if (url.pathname === '/api/mail/threads') return respond(200, { threads: [], nextCursor: null });
      return respond(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    setWidth(1280);
    sessionStore.reset();
    appShellStore.reset();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-6/AC-01 admin mở /admin thì tới /admin/accounts; "Quản trị" là mục mở trên cột icon; menu sáu mục (tạm ẩn Chuyển nhân viên thành alias) theo thứ tự; không có ba thẻ lớn', async () => {
    sessionStore.set(admin);
    const { router, container } = open('/admin');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
    expect(within(adminMenu()).getAllByRole('link').map((link) => link.textContent)).toEqual(MENU);
    expect(container.querySelector('a.admin-card')).toBeNull();
  });

  it('SPEC-6/AC-03 ở /admin/accounts "Tài khoản" là trang hiện tại, sáu mục còn lại không; tiêu đề trang "Tài khoản"', async () => {
    sessionStore.set(admin);
    open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    const current = within(adminMenu()).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Tài khoản']);
  });

  it('SPEC-6/AC-40 ở /admin/hubs "Hub" là trang hiện tại, "Tài khoản" không; ở 375 trong ngăn kéo "Hub" là trang hiện tại', async () => {
    sessionStore.set(admin);
    open('/admin/hubs');
    await screen.findByRole('heading', { name: 'Hub' });
    const current = within(adminMenu()).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Hub']);
    cleanup();
    setWidth(375);
    open('/admin/hubs');
    fireEvent.click(await screen.findByRole('button', { name: '☰' }));
    const drawer = screen.getByRole('dialog');
    expect(within(drawer).getByRole('link', { name: 'Hub' }).getAttribute('aria-current')).toBe('page');
  });

  it('SPEC-6/AC-57 admin ở /admin/hubs bấm icon "Quản trị" thì /admin/accounts mở, "Quản trị" là mục mở, menu là menu quản trị sáu mục (tạm ẩn Chuyển nhân viên thành alias)', async () => {
    sessionStore.set(admin);
    const { router } = open('/admin/hubs');
    await screen.findByRole('heading', { name: 'Hub' });
    fireEvent.click(within(appsNav()).getByRole('link', { name: 'Quản trị' }));
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
    expect(within(adminMenu()).getAllByRole('link').map((link) => link.textContent)).toEqual(MENU);
  });

  it('SPEC-6/AC-58 phiên alias ở /inbox: cột icon ở 1280 và ngăn kéo ở 375 không có "Quản trị"', async () => {
    sessionStore.set(alias);
    open('/inbox');
    await screen.findByRole('navigation', { name: strings.drive.apps });
    expect(within(appsNav()).queryByText('Quản trị')).toBeNull();
    expect(within(appsNav()).getAllByRole('link')).toHaveLength(3);
    cleanup();
    setWidth(375);
    open('/inbox');
    fireEvent.click(await screen.findByRole('button', { name: '☰' }));
    expect(within(screen.getByRole('dialog')).queryByText('Quản trị')).toBeNull();
  });

  it('SPEC-6/AC-59 phiên alias mở bốn trang quản trị mới: mỗi lần về /inbox, 0 lời gọi API quản trị, không có nút của các trang đó', async () => {
    sessionStore.set(alias);
    for (const path of ['/admin/upgrades', '/admin/conversions', '/admin/announcements', '/admin/reconciliation']) {
      const { router } = open(path);
      await screen.findByRole('navigation', { name: strings.drive.apps });
      expect(router.state.location.pathname).toBe('/inbox');
      for (const name of ['Tạo admin', 'Kiểm delegation', 'Xem trước', 'Gửi', 'Chạy đối soát']) expect(screen.queryByRole('button', { name })).toBeNull();
      cleanup();
    }
    expect(adminCalls(fetchMock)).toHaveLength(0);
  });

  it('SPEC-6/AC-59 admin mở bốn trang quản trị mới: mỗi trang có tiêu đề bằng chữ của mục menu và mục đó là trang hiện tại', async () => {
    sessionStore.set(admin);
    const pages = [
      ['/admin/upgrades', 'Nâng cấp alias'],
      ['/admin/announcements', 'Thông báo'],
      ['/admin/reconciliation', 'Đối soát'],
    ];
    for (const [path, title] of pages) {
      open(path);
      await screen.findByRole('heading', { name: title });
      expect(within(adminMenu()).getByRole('link', { name: title }).getAttribute('aria-current')).toBe('page');
      cleanup();
    }
  });

  it('SPEC-6/AC-114 chưa đăng nhập mở /admin/upgrades: trang đăng nhập, 0 lời gọi API quản trị; đăng nhập bằng admin thì /admin/upgrades mở', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/auth/session') return respond(401, { code: 'UNAUTHENTICATED' });
      if (url.pathname === '/api/auth/login') return respond(200, { role: 'admin', displayName: 'Quản trị', mustChangePassword: false, resetNotices: [] });
      return respond(404);
    });
    const { router } = open('/admin/upgrades');
    const password = await screen.findByLabelText(strings.login.password);
    expect(router.state.location.pathname).toBe('/login');
    expect(adminCalls(fetchMock)).toHaveLength(0);
    fireEvent.change(screen.getByLabelText(strings.login.address), { target: { value: 'qt@example.test' } });
    fireEvent.change(password, { target: { value: 'Mat-khau-1234' } });
    fireEvent.click(screen.getByRole('button', { name: strings.login.submit }));
    await screen.findByRole('heading', { name: 'Nâng cấp alias' });
    expect(router.state.location.pathname).toBe('/admin/upgrades');
  });

  it('SPEC-6/AC-115 phiên alias mở /admin/reconciliation: về /inbox, 0 lời gọi API đối soát', async () => {
    sessionStore.set(alias);
    const { router } = open('/admin/reconciliation');
    await screen.findByRole('navigation', { name: strings.drive.apps });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(adminCalls(fetchMock, '/api/admin/reconciliation')).toHaveLength(0);
    expect(screen.queryByRole('navigation', { name: 'Quản trị' })).toBeNull();
  });

  it('SPEC-6/AC-127 admin ở /admin/accounts rộng 1280: bốn icon Hộp thư, Lịch, Drive, Quản trị; ba icon đầu mờ, nhận focus, có chú thích; bấm Hộp thư vẫn ở /admin/accounts', async () => {
    sessionStore.set(admin);
    const { router } = open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    const items = Array.from(appsNav().querySelectorAll('.app-nav-item'));
    expect(items.map((item) => item.querySelector('.app-nav-label')!.textContent)).toEqual(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    for (const item of items.slice(0, 3)) {
      expect(item.getAttribute('aria-disabled')).toBe('true');
      expect(item.hasAttribute('href')).toBe(false);
      expect((item as HTMLElement).tabIndex).toBe(0);
      const hint = document.getElementById(item.getAttribute('aria-describedby')!);
      expect(hint?.textContent).toBe(HINT);
    }
    fireEvent.click(items[0]!);
    expect(router.state.location.pathname).toBe('/admin/accounts');
    (items[1] as HTMLElement).focus();
    expect(document.activeElement).toBe(items[1]);
  });

  it('SPEC-6/AC-128 admin ở /admin/accounts rộng 375 bấm ☰: ngăn kéo có Hộp thư, Lịch, Drive mờ, dòng chú thích, Quản trị và sáu mục (tạm ẩn Chuyển nhân viên thành alias) menu; bấm Hộp thư không đổi trang', async () => {
    setWidth(375);
    sessionStore.set(admin);
    const { router } = open('/admin/accounts');
    fireEvent.click(await screen.findByRole('button', { name: '☰' }));
    const drawer = screen.getByRole('dialog');
    const items = Array.from(drawer.querySelectorAll('.app-nav-item'));
    expect(items.map((item) => item.querySelector('.app-nav-label')!.textContent)).toEqual(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    expect(items.slice(0, 3).map((item) => item.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    expect(within(drawer).getByText(HINT, { selector: '.app-nav-note' })).toBeTruthy();
    expect(within(drawer).getByRole('navigation', { name: 'Quản trị' }).querySelectorAll('a')).toHaveLength(6);
    fireEvent.click(items[0]!);
    expect(router.state.location.pathname).toBe('/admin/accounts');
  });

  it('SPEC-6/AC-02 ở 375 bấm "Hub" trong ngăn kéo thì /admin/hubs mở và ngăn kéo đóng', async () => {
    setWidth(375);
    sessionStore.set(admin);
    const { router } = open('/admin/accounts');
    fireEvent.click(await screen.findByRole('button', { name: '☰' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Hub' }));
    await screen.findByRole('heading', { name: 'Hub' });
    expect(router.state.location.pathname).toBe('/admin/hubs');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('SPEC-6/AC-23 phiên alias mở /admin: về /inbox, không có menu quản trị và cột icon không có "Quản trị"', async () => {
    sessionStore.set(alias);
    const { router } = open('/admin');
    await screen.findByRole('navigation', { name: strings.drive.apps });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(screen.queryByRole('navigation', { name: 'Quản trị' })).toBeNull();
    expect(within(appsNav()).queryByText('Quản trị')).toBeNull();
  });

  it('SPEC-6/AC-41 phiên alias mở /admin/hubs: về /inbox, không có menu quản trị, 0 lời gọi API hub', async () => {
    sessionStore.set(alias);
    const { router } = open('/admin/hubs');
    await screen.findByRole('navigation', { name: strings.drive.apps });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(screen.queryByRole('navigation', { name: 'Quản trị' })).toBeNull();
    expect(adminCalls(fetchMock, '/api/admin/hubs')).toHaveLength(0);
  });

  it('SPEC-5/AC-44 logo của phiên admin trỏ về /admin', async () => {
    sessionStore.set(admin);
    const { container } = open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(container.querySelector('a.session-bar-brand')!.getAttribute('href')).toBe('/admin');
  });
});
