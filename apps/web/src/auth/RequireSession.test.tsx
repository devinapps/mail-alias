import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../api/client';
import { strings } from '../i18n/vi';
import { mailRoutes } from '../mail/mail-routes';
import { mailStrings } from '../mail/view-route';
import { routes } from '../routes';
import { appShellStore } from '../ui/AppShell';
import { sessionStore } from './session-store';

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
const admin = { address: 'qt@example.test', displayName: 'Quan Tri', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const open = (path: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
};

// SPEC-5/R-09 (1.0.0): Lịch sử bảo mật, Đổi mật khẩu, Đăng xuất nằm trong menu tài khoản; mở menu trước khi bấm mục.
const openAccountMenu = () => fireEvent.click(document.querySelector('[data-session-part="menu"]') as HTMLElement);

describe('route guard theo phiên và vai trò', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    appShellStore.reset();
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('chưa có phiên trong bộ nhớ: hỏi máy chủ, 401 thì về trang đăng nhập', async () => {
    fetchMock.mockResolvedValue(respond(401));
    const router = open('/inbox');
    await screen.findByRole('heading', { name: strings.login.title });
    expect(router.state.location.pathname).toBe('/login');
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.anything());
  });

  it('máy chủ lỗi 503 khi khôi phục phiên: ở lại trang, hiện câu tiếng Việt và nút thử lại; thử lại được 200 thì vào trang', async () => {
    fetchMock.mockResolvedValueOnce(respond(503));
    const router = open('/inbox');
    await screen.findByText(strings.sessionUnavailable.message);
    expect(router.state.location.pathname).toBe('/inbox');

    fetchMock.mockResolvedValueOnce(respond(200, { ...alias, mustChangePassword: false, resetNotices: [] }));
    fireEvent.click(screen.getByRole('button', { name: strings.sessionUnavailable.retry }));
    await screen.findByRole('heading', { name: strings.inbox.title });
  });

  it('alias vào gốc thì tới /inbox; admin vào gốc thì tới /admin', async () => {
    sessionStore.set(alias);
    const aliasRouter = open('/');
    await screen.findByRole('heading', { name: strings.inbox.title });
    expect(aliasRouter.state.location.pathname).toBe('/inbox');
    cleanup();

    sessionStore.set(admin);
    const adminRouter = open('/');
    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    expect(adminRouter.state.location.pathname).toBe('/admin/accounts');
  });

  it('vai trò sai bị đưa về trang của chính vai trò đó: alias vào /admin tới /inbox, admin vào /inbox tới /admin', async () => {
    sessionStore.set(alias);
    const aliasRouter = open('/admin');
    await screen.findByRole('heading', { name: strings.inbox.title });
    expect(aliasRouter.state.location.pathname).toBe('/inbox');
    cleanup();

    sessionStore.set(admin);
    const adminRouter = open('/inbox');
    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    expect(adminRouter.state.location.pathname).toBe('/admin/accounts');
  });

  it('trang đăng nhập đã có phiên thì không hiện lại form: đưa tới trang của vai trò', async () => {
    sessionStore.set(admin);
    const router = open('/login');
    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    expect(router.state.location.pathname).toBe('/admin/accounts');
  });

  it('SPEC-1/AC-08 một request đang đăng nhập nhận 401 thì trang về trang đăng nhập và không còn tên hiển thị', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValue(respond(401));
    const router = open('/inbox');
    await screen.findByText(alias.displayName);

    await act(async () => {
      await apiFetch('/api/mail/threads');
    });

    await screen.findByRole('heading', { name: strings.login.title });
    expect(router.state.location.pathname).toBe('/login');
    expect(document.body.textContent).not.toContain(alias.displayName);
    expect(document.body.textContent).not.toContain(alias.address);
  });

  it('SPEC-1/AC-15 bấm đăng xuất: màn hình giữ nguyên tới khi máy chủ xác nhận, rồi về đăng nhập không còn địa chỉ, tên, vai trò', async () => {
    sessionStore.set(alias);
    let confirm: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (confirm = resolve)));
    const router = open('/inbox');
    await screen.findByText(alias.displayName);

    openAccountMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: strings.logout.button }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST' })));
    expect(screen.getByText(alias.displayName)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/inbox');

    await act(async () => confirm(respond(204)));

    await screen.findByRole('heading', { name: strings.login.title });
    expect(router.state.location.pathname).toBe('/login');
    const page = document.body.textContent ?? '';
    for (const value of [alias.address, alias.displayName, alias.role]) expect(page).not.toContain(value);
    expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toMatch(/example\.test|Nguyen An/);
  });

  it('SPEC-1/AC-15 đăng xuất lỗi (500): ở lại trang, hiện câu lỗi tiếng Việt và còn nút để thử lại', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValue(respond(500));
    const router = open('/inbox');
    await screen.findByText(alias.displayName);

    openAccountMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: strings.logout.button }));

    await screen.findByText(strings.logout.failed);
    expect(router.state.location.pathname).toBe('/inbox');
    expect(screen.getByText(alias.displayName)).toBeTruthy();
    openAccountMenu();
    expect(screen.getByRole('menuitem', { name: strings.logout.button })).toBeTruthy();
  });

  it('SPEC-1/AC-51 đăng xuất khi máy chủ trả 204 cho phiên đã hết hạn hay không có phiên: vẫn về trang đăng nhập', async () => {
    for (let round = 0; round < 2; round += 1) {
      sessionStore.set(round === 0 ? alias : admin);
      fetchMock.mockReset();
      // Trang Tài khoản của admin đọc danh sách; phiên chỉ hết hạn ở lời gọi đăng xuất.
      fetchMock.mockImplementation(async (input) =>
        String(input) === '/api/auth/logout' ? respond(204) : String(input).startsWith('/api/admin/accounts') ? respond(200, { items: [], total: 0 }) : respond(401),
      );
      const router = open(round === 0 ? '/inbox' : '/admin/accounts');
      await screen.findByText(round === 0 ? alias.displayName : admin.displayName);
      openAccountMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: strings.logout.button }));
      await screen.findByRole('heading', { name: strings.login.title });
      expect(router.state.location.pathname).toBe('/login');
      cleanup();
    }
  });
  // PLAN-6/TK-08, SPEC-5/R-09: thanh phiên ở đầu mọi màn hình sau đăng nhập.
  it('SPEC-5/AC-20 thanh phiên là hàng trên cùng và duy nhất: logo InApps (chữ thay thế InApps) rồi ☰, bên phải nút "Nguyen An ▾"; không có Lịch sử bảo mật hay Đăng xuất hiện trực tiếp', async () => {
    sessionStore.set(alias);
    fetchMock.mockImplementation(async () => respond(200, { threads: [], nextCursor: null }));
    const { container } = render(<RouterProvider router={createMemoryRouter([...mailRoutes, ...routes], { initialEntries: ['/inbox'] })} />);
    await screen.findByRole('navigation', { name: mailStrings.navLabel });
    const bar = container.querySelector('header.session-bar')!;
    expect(container.querySelectorAll('header')).toHaveLength(1);
    expect(container.firstElementChild).toBe(bar);
    expect(bar.firstElementChild!.getAttribute('data-session-part')).toBe('brand');
    expect(bar.children[1]!.textContent).toBe('☰');
    const parts = Array.from(bar.querySelectorAll('[data-session-part]')).map(
      (element) => `${element.getAttribute('data-session-part')}:${element.querySelector('img')?.getAttribute('alt') ?? element.textContent}`,
    );
    expect(parts).toEqual(['brand:InApps', 'menu:Nguyen An▾', 'name:Nguyen An']);
    expect(bar.querySelector('[data-session-part="menu"]')!.getAttribute('aria-haspopup')).toBe('menu');
    expect(bar.textContent).not.toContain(strings.securityHistory.link);
    expect(bar.textContent).not.toContain(strings.logout.button);
  });

  it('SPEC-5/AC-57 phiên mật khẩu tạm bị buộc đổi ở /change-password: chỉ có thanh trên với logo và nút tài khoản; không có ☰, cột icon, cột menu hay ô tìm', async () => {
    sessionStore.set({ ...alias, mustChangePassword: true });
    open('/change-password');
    await screen.findByText(alias.displayName);
    expect(document.querySelectorAll('header.session-bar')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'InApps' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('SPEC-5/AC-58 alias có 2 thông báo đặt lại mở /security-history: khung ba cột với cột menu của Hộp thư; khối thông báo đầu cột nội dung; thanh trên không có ô tìm', async () => {
    const notices = [
      { at: '2026-11-01T02:00:00Z', adminAddress: 'a@inapps.net', text: 'a@inapps.net đặt lại mật khẩu lúc 09:00 ngày 01/11/2026' },
      { at: '2026-11-02T02:00:00Z', adminAddress: 'b@inapps.net', text: 'b@inapps.net đặt lại mật khẩu lúc 09:00 ngày 02/11/2026' },
    ];
    sessionStore.set({ ...alias, resetNotices: notices as never });
    fetchMock.mockImplementation(async () => respond(200, { items: [] }));
    open('/security-history');
    const menu = await screen.findByRole('navigation', { name: mailStrings.navLabel });
    expect(within(menu).getByRole('link', { name: strings.compose.link })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Ứng dụng' })).toBeTruthy();
    const region = screen.getByRole('region', { name: strings.resetNotices.label });
    expect(region.parentElement!.className).toContain('app-shell-content');
    expect(region.parentElement!.firstElementChild).toBe(region);
    expect(within(region).getAllByRole('listitem')).toHaveLength(2);
    expect(document.querySelectorAll('header.session-bar')).toHaveLength(1);
    expect(screen.getByRole('button', { name: '☰' })).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  // PLAN-6/TK-15, SPEC-5/R-09 (0.8.0): logo InApps bấm được.
  it('SPEC-5/AC-44 bấm logo: alias về /inbox, admin về /admin; ảnh logo trỏ tới inapps.net', async () => {
    // SPEC-6/R-12: /admin của admin chuyển tiếp tới /admin/accounts.
    for (const [session, home, landed] of [[alias, '/inbox', '/inbox'], [admin, '/admin', '/admin/accounts']] as const) {
      sessionStore.set(session);
      const router = open('/security-history');
      const logo = await screen.findByRole('link', { name: 'InApps' });
      expect(logo.querySelector('img')?.getAttribute('src')).toBe('https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg');
      expect(logo.getAttribute('href')).toBe(home);
      fireEvent.click(logo);
      await waitFor(() => expect(router.state.location.pathname).toBe(landed));
      cleanup();
    }
  });

  it('SPEC-5/AC-21 tên hiển thị 80 ký tự nằm trong phần tử cắt một dòng, có title là tên đầy đủ; menu mở có bốn mục', async () => {
    const longName = 'N'.repeat(80);
    sessionStore.set({ ...alias, displayName: longName });
    const { container } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/inbox'] })} />);
    await screen.findByRole('heading', { name: strings.inbox.title });
    const name = container.querySelector('[data-session-part="name"]')!;
    expect(name.textContent).toBe(longName);
    expect(name.getAttribute('title')).toBe(longName);
    expect(name.className).toContain('session-bar-name');
    openAccountMenu();
    expect(screen.getAllByRole('menuitem')).toHaveLength(4);
  });

  it('SPEC-5/AC-22 phiên admin ở /admin có cùng thanh phiên với tên hiển thị của admin', async () => {
    sessionStore.set({ ...admin, displayName: 'Quản trị' });
    const { container } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin'] })} />);
    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    const bar = container.querySelector('header.session-bar')!;
    expect(bar.querySelector('[data-session-part="name"]')!.textContent).toBe('Quản trị');
    openAccountMenu();
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([strings.changePassword.title, strings.securityHistory.link, strings.logout.button]);
  });

  it('SPEC-5/AC-23 đăng xuất chậm rồi lỗi 500: lúc chờ mục Đăng xuất bị khóa; sau đó vẫn ở trang, menu đóng, thông báo ngay dưới thanh phiên, Đăng xuất bấm lại được', async () => {
    sessionStore.set(alias);
    let fail: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => (fail = resolve)));
    const router = createMemoryRouter(routes, { initialEntries: ['/inbox'] });
    const { container } = render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { name: strings.inbox.title });
    openAccountMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: strings.logout.button }));
    openAccountMenu();
    expect((screen.getByRole('menuitem', { name: strings.logout.button }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => fail(respond(500)));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Không đăng xuất được. Hãy thử lại.');
    expect(container.querySelector('header.session-bar')!.nextElementSibling).toBe(alert);
    expect(router.state.location.pathname).toBe('/inbox');
    expect(screen.queryByRole('menu')).toBeNull();
    openAccountMenu();
    expect((screen.getByRole('menuitem', { name: strings.logout.button }) as HTMLButtonElement).disabled).toBe(false);
  });

  // PLAN-6/TK-16, SPEC-5/R-09 (1.0.0): menu tài khoản.
  it('SPEC-5/AC-45 menu có Đổi mật khẩu, Chữ ký, Lịch sử bảo mật, Đăng xuất (đỏ, đường kẻ trên); Đổi mật khẩu tới /change-password, Lịch sử bảo mật tới /security-history, menu đóng', async () => {
    sessionStore.set(alias);
    const router = open('/inbox');
    await screen.findByText(alias.displayName);
    openAccountMenu();
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([strings.changePassword.title, strings.signature.title, strings.securityHistory.link, strings.logout.button]);
    expect(items[3]!.className).toContain('account-menu-danger');
    fireEvent.click(screen.getByRole('menuitem', { name: strings.changePassword.title }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/change-password'));
    expect(screen.queryByRole('menu')).toBeNull();
    openAccountMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: strings.securityHistory.link }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/security-history'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('SPEC-5/AC-46 bấm ra ngoài hay nhấn Esc thì menu đóng; Enter trên nút mở menu; Enter trên Đăng xuất gọi đăng xuất', async () => {
    sessionStore.set(alias);
    fetchMock.mockResolvedValue(respond(500));
    open('/inbox');
    await screen.findByText(alias.displayName);
    const trigger = document.querySelector('[data-session-part="menu"]') as HTMLElement;
    openAccountMenu();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
    openAccountMenu();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(trigger);
    const logoutItem = screen.getByRole('menuitem', { name: strings.logout.button });
    expect(logoutItem.tagName).toBe('BUTTON');
    fireEvent.click(logoutItem);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST' })));
  });

  it('SPEC-5/AC-47 phiên phải đổi mật khẩu ở /change-password: menu có ba mục; Lịch sử bảo mật tới /security-history; Đăng xuất về đăng nhập', async () => {
    sessionStore.set({ ...alias, mustChangePassword: true });
    fetchMock.mockImplementation(async (input) => (String(input) === '/api/auth/logout' ? respond(204) : respond(200, { items: [] })));
    const router = open('/change-password');
    await screen.findByText(alias.displayName);
    openAccountMenu();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
    fireEvent.click(screen.getByRole('menuitem', { name: strings.securityHistory.link }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/security-history'));
    openAccountMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: strings.logout.button }));
    await screen.findByRole('heading', { name: strings.login.title });
  });
});
