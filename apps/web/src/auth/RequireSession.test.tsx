import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../api/client';
import { strings } from '../i18n/vi';
import { routes } from '../routes';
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
    await screen.findByRole('heading', { name: strings.admin.title });
    expect(adminRouter.state.location.pathname).toBe('/admin');
  });

  it('vai trò sai bị đưa về trang của chính vai trò đó: alias vào /admin tới /inbox, admin vào /inbox tới /admin', async () => {
    sessionStore.set(alias);
    const aliasRouter = open('/admin');
    await screen.findByRole('heading', { name: strings.inbox.title });
    expect(aliasRouter.state.location.pathname).toBe('/inbox');
    cleanup();

    sessionStore.set(admin);
    const adminRouter = open('/inbox');
    await screen.findByRole('heading', { name: strings.admin.title });
    expect(adminRouter.state.location.pathname).toBe('/admin');
  });

  it('trang đăng nhập đã có phiên thì không hiện lại form: đưa tới trang của vai trò', async () => {
    sessionStore.set(admin);
    const router = open('/login');
    await screen.findByRole('heading', { name: strings.admin.title });
    expect(router.state.location.pathname).toBe('/admin');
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
      fetchMock.mockImplementation(async (input) => (String(input) === '/api/auth/logout' ? respond(204) : respond(401)));
      const router = open(round === 0 ? '/inbox' : '/admin');
      await screen.findByText(round === 0 ? alias.displayName : admin.displayName);
      openAccountMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: strings.logout.button }));
      await screen.findByRole('heading', { name: strings.login.title });
      expect(router.state.location.pathname).toBe('/login');
      cleanup();
    }
  });
  // PLAN-6/TK-08, SPEC-5/R-09: thanh phiên ở đầu mọi màn hình sau đăng nhập.
  it('SPEC-5/AC-20 thanh phiên là hàng trên cùng: logo InApps (chữ thay thế InApps) rồi nút menu tài khoản có tên hiển thị; không có Lịch sử bảo mật hay Đăng xuất hiện trực tiếp', async () => {
    sessionStore.set(alias);
    const { container } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/inbox'] })} />);
    await screen.findByRole('heading', { name: strings.inbox.title });
    const bar = container.querySelector('header.session-bar')!;
    expect(bar).not.toBeNull();
    expect(container.firstElementChild).toBe(bar);
    const parts = Array.from(bar.querySelectorAll('[data-session-part]')).map(
      (element) => `${element.getAttribute('data-session-part')}:${element.querySelector('img')?.getAttribute('alt') ?? element.textContent}`,
    );
    expect(parts).toEqual(['brand:InApps', 'menu:Nguyen An▾', 'name:Nguyen An']);
    expect(bar.querySelector('[data-session-part="menu"]')!.getAttribute('aria-haspopup')).toBe('menu');
  });

  // PLAN-6/TK-15, SPEC-5/R-09 (0.8.0): logo InApps bấm được.
  it('SPEC-5/AC-44 bấm logo: alias về /inbox, admin về /admin; ảnh logo trỏ tới inapps.net', async () => {
    for (const [session, home] of [[alias, '/inbox'], [admin, '/admin']] as const) {
      sessionStore.set(session);
      const router = open('/security-history');
      const logo = await screen.findByRole('link', { name: 'InApps' });
      expect(logo.querySelector('img')?.getAttribute('src')).toBe('https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg');
      fireEvent.click(logo);
      expect(router.state.location.pathname).toBe(home);
      cleanup();
    }
  });

  it('SPEC-5/AC-21 tên hiển thị 80 ký tự nằm trong phần tử cắt một dòng, có title là tên đầy đủ; menu mở có ba mục', async () => {
    const longName = 'N'.repeat(80);
    sessionStore.set({ ...alias, displayName: longName });
    const { container } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/inbox'] })} />);
    await screen.findByRole('heading', { name: strings.inbox.title });
    const name = container.querySelector('[data-session-part="name"]')!;
    expect(name.textContent).toBe(longName);
    expect(name.getAttribute('title')).toBe(longName);
    expect(name.className).toContain('session-bar-name');
    openAccountMenu();
    expect(screen.getAllByRole('menuitem')).toHaveLength(3);
  });

  it('SPEC-5/AC-22 phiên admin ở /admin có cùng thanh phiên với tên hiển thị của admin', async () => {
    sessionStore.set({ ...admin, displayName: 'Quản trị' });
    const { container } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin'] })} />);
    await screen.findByRole('heading', { name: strings.admin.title });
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
  it('SPEC-5/AC-45 menu có Đổi mật khẩu, Lịch sử bảo mật, Đăng xuất (đỏ, đường kẻ trên); Đổi mật khẩu tới /change-password, Lịch sử bảo mật tới /security-history, menu đóng', async () => {
    sessionStore.set(alias);
    const router = open('/inbox');
    await screen.findByText(alias.displayName);
    openAccountMenu();
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual([strings.changePassword.title, strings.securityHistory.link, strings.logout.button]);
    expect(items[2]!.className).toContain('account-menu-danger');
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
