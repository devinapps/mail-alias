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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionStore } from './session-store';

// jsdom không nạp CSS; kiểm luật của tệp CSS khi AC nêu giá trị hiển thị (e2e đo giá trị tính ra).
const sessionBarCss = readFileSync(join(__dirname, 'session-bar.css'), 'utf8');
const rule = (css: string, selector: string): string => {
  const match = css.match(new RegExp(`^${selector.replace(/[.[\]()*:']/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'));
  if (match === null) throw new Error(`thiếu luật ${selector}`);
  return match[1]!;
};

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
  it('SPEC-5/AC-20 thanh phiên là hàng trên cùng và duy nhất ở 1280: ☰, logo InApps, bộ chuyển ứng dụng, nút sáng/tối, nút tài khoản (avatar "N", "Nguyen An", "▾"); không có Lịch sử bảo mật hay Đăng xuất hiện trực tiếp; cao 52px, dải gradient 2px', async () => {
    sessionStore.set(alias);
    fetchMock.mockImplementation(async () => respond(200, { threads: [], nextCursor: null }));
    const { container } = render(<RouterProvider router={createMemoryRouter([...mailRoutes, ...routes], { initialEntries: ['/inbox'] })} />);
    await screen.findByRole('navigation', { name: mailStrings.navLabel });
    const bar = container.querySelector('header.session-bar')!;
    expect(container.querySelectorAll('header')).toHaveLength(1);
    expect(container.firstElementChild).toBe(bar);
    // SPEC-5/R-17: ☰ là mục đầu, bên trái logo.
    expect(bar.firstElementChild!.textContent).toBe('☰');
    expect(bar.children[1]!.getAttribute('data-session-part')).toBe('brand');
    const order = Array.from(bar.querySelectorAll('button, a, input')).map((el) => el.getAttribute('aria-label') ?? el.querySelector('img')?.getAttribute('alt') ?? el.textContent);
    expect(order).toEqual(['☰', 'InApps', strings.nav.mail, strings.nav.calendar, strings.nav.drive, strings.mailSearch.link, strings.preferences.themeToggle, 'NNguyen An▾']);
    const account = bar.querySelector('[data-session-part="menu"]')!;
    expect(account.getAttribute('aria-haspopup')).toBe('menu');
    expect(Array.from(account.children).map((child) => child.textContent)).toEqual(['N', 'Nguyen An', '▾']);
    expect(bar.textContent).not.toContain(strings.securityHistory.link);
    expect(bar.textContent).not.toContain(strings.logout.button);
    // jsdom không nạp CSS: kích thước và dải gradient kiểm qua luật CSS (e2e đo giá trị tính ra).
    const css = rule(sessionBarCss, '.session-bar');
    expect(css).toMatch(/min-height:\s*var\(--shell-bar-height\)/);
    expect(css).toMatch(/background:\s*var\(--surface\)/);
    expect(css).toMatch(/border-bottom:\s*1px solid var\(--border\)/);
    const strip = rule(sessionBarCss, '.session-bar::after');
    expect(strip).toMatch(/height:\s*2px/);
    expect(strip).toMatch(/linear-gradient\(90deg,\s*#f39748,\s*#ec503e\)/);
  });

  it('SPEC-5/AC-57 phiên mật khẩu tạm bị buộc đổi ở /change-password, 1280 và 375: chỉ có thanh trên với logo và nút tài khoản (avatar "N"); không có ☰, bộ chuyển ứng dụng, sidebar, thanh dưới, ô tìm hay nút sáng/tối', async () => {
    for (const width of [1280, 375]) {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
      sessionStore.set({ ...alias, mustChangePassword: true });
      open('/change-password');
      await screen.findByText(alias.displayName);
      expect(document.querySelectorAll('header.session-bar')).toHaveLength(1);
      expect(screen.getByRole('link', { name: 'InApps' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(screen.queryByRole('button', { name: strings.preferences.themeToggle })).toBeNull();
      const bar = document.querySelector('header.session-bar')!;
      expect(Array.from(bar.querySelectorAll('button, a')).map((el) => el.getAttribute('data-session-part'))).toEqual(['brand', 'menu']);
      expect(bar.querySelector('[data-session-part="menu"]')!.firstElementChild!.textContent).toBe('N');
      cleanup();
    }
  });

  it('SPEC-5/AC-58 alias có 2 thông báo đặt lại mở /security-history ở 1280: khung có thanh trên và sidebar của Hộp thư; khối thông báo đầu vùng nội dung ngay dưới thanh trên; thanh trên không có ô tìm', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const notices = [
      { at: '2026-11-01T02:00:00Z', adminAddress: 'a@inapps.net', text: 'a@inapps.net đặt lại mật khẩu lúc 09:00 ngày 01/11/2026' },
      { at: '2026-11-02T02:00:00Z', adminAddress: 'b@inapps.net', text: 'b@inapps.net đặt lại mật khẩu lúc 09:00 ngày 02/11/2026' },
    ];
    sessionStore.set({ ...alias, resetNotices: notices as never });
    fetchMock.mockImplementation(async () => respond(200, { items: [] }));
    open('/security-history');
    const menu = await screen.findByRole('navigation', { name: mailStrings.navLabel });
    expect(within(menu).getByRole('link', { name: strings.compose.link })).toBeTruthy();
    expect(document.querySelectorAll('header.session-bar')).toHaveLength(1);
    const region = screen.getByRole('region', { name: strings.resetNotices.label });
    expect(region.parentElement!.className).toContain('app-shell-content');
    expect(region.parentElement!.firstElementChild).toBe(region);
    expect(within(region).getAllByRole('listitem')).toHaveLength(2);
    expect(menu.closest('header')).toBeNull();
    const bar = document.querySelector('header.session-bar')!;
    expect(bar.querySelector('input, [role="searchbox"]')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  // PLAN-6/TK-15, SPEC-5/R-09 (0.8.0): logo InApps bấm được.
  it('SPEC-5/AC-44 bấm logo: alias ở /mail/sent về /inbox, admin ở /admin/hubs về /admin (tới /admin/accounts); ảnh logo có nguồn https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg', async () => {
    fetchMock.mockImplementation(async () => respond(200, { threads: [], nextCursor: null, items: [] }));
    // SPEC-6/R-12: /admin của admin chuyển tiếp tới /admin/accounts.
    for (const [session, from, home, landed] of [[alias, '/mail/sent', '/inbox', '/inbox'], [admin, '/admin/hubs', '/admin', '/admin/accounts']] as const) {
      sessionStore.set(session);
      const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [from] });
      render(<RouterProvider router={router} />);
      const logo = await screen.findByRole('link', { name: 'InApps' });
      expect(router.state.location.pathname).toBe(from);
      expect(logo.querySelector('img')?.getAttribute('src')).toBe('https://inapps.net/wp-content/uploads/2026/08/inapps-logo.svg');
      expect(logo.getAttribute('href')).toBe(home);
      fireEvent.click(logo);
      await waitFor(() => expect(router.state.location.pathname).toBe(landed));
      cleanup();
    }
  });

  it('SPEC-5/AC-21 ở 375 và 1280: tên hiển thị 80 ký tự nằm trong phần tử cắt một dòng (title là tên đầy đủ), "▾" vẫn trong nút; menu mở có bốn mục ("Đổi mật khẩu", "Chữ ký", "Lịch sử bảo mật", "Đăng xuất")', async () => {
    const longName = 'N'.repeat(80);
    const nameCss = Array.from(sessionBarCss.matchAll(/^\.session-bar-name\s*\{([^}]*)\}/gm)).map((match) => match[1]).join('\n');
    expect(nameCss).toMatch(/overflow:\s*hidden/);
    expect(nameCss).toMatch(/text-overflow:\s*ellipsis/);
    expect(nameCss).toMatch(/white-space:\s*nowrap/);
    expect(nameCss).toMatch(/max-width:\s*min\(40vw,\s*280px\)/);
    expect(rule(sessionBarCss, '.account-menu-list')).toMatch(/max-width:\s*calc\(100vw - 2 \* var\(--gutter\)\)/);
    for (const width of [375, 1280]) {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
      sessionStore.set({ ...alias, displayName: longName });
      const { container } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/inbox'] })} />);
      await screen.findByRole('heading', { name: strings.inbox.title });
      const trigger = container.querySelector('[data-session-part="menu"]')!;
      const name = trigger.querySelector('[data-session-part="name"]')!;
      expect(name.textContent).toBe(longName);
      expect(name.getAttribute('title')).toBe(longName);
      expect(name.className).toContain('session-bar-name');
      expect(Array.from(trigger.children).map((child) => child.textContent)).toEqual(['N', longName, '▾']);
      openAccountMenu();
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
        strings.changePassword.title,
        strings.signature.title,
        strings.securityHistory.link,
        strings.logout.button,
      ]);
      cleanup();
    }
  });

  it('SPEC-5/AC-22 phiên admin ở /admin: nút tài khoản có avatar là chữ cái đầu tên hiển thị của chính admin ("C" cho "Cường", "Q" cho "Quản trị"), tên và "▾"; menu đúng ba mục', async () => {
    for (const [displayName, letter] of [['Cường', 'C'], ['Quản trị', 'Q']] as const) {
      sessionStore.set({ ...admin, displayName });
      const { container } = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin'] })} />);
      await screen.findByRole('heading', { name: strings.admin.accounts.title });
      const bar = container.querySelector('header.session-bar')!;
      const account = bar.querySelector('[data-session-part="menu"]')!;
      expect(Array.from(account.children).map((child) => child.textContent)).toEqual([letter, displayName, '▾']);
      openAccountMenu();
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([strings.changePassword.title, strings.securityHistory.link, strings.logout.button]);
      cleanup();
    }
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

// PLAN-7/TK-40, SPEC-6/R-26 (ASM-21, ASM-30, ASM-31): phiên bị buộc đổi mật khẩu mở /admin/*, đường quay lại sau đăng nhập.
describe('phiên bị buộc đổi mật khẩu và đường quay lại (SPEC-6/R-26)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const tempAdmin = { ...admin, mustChangePassword: true } as const;
  let loginAs: typeof admin | typeof tempAdmin = admin;
  const setWidth = (width: number) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  const adminCalls = () => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname.startsWith('/api/admin'));
  const track = (router: ReturnType<typeof open>) => {
    const visited: string[] = [router.state.location.pathname];
    router.subscribe((state) => {
      if (visited.at(-1) !== state.location.pathname) visited.push(state.location.pathname);
    });
    return visited;
  };
  const signIn = async () => {
    fireEvent.change(screen.getByLabelText(strings.login.address), { target: { value: admin.address } });
    fireEvent.change(screen.getByLabelText(strings.login.password), { target: { value: 'Moi#12345' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.login.submit }));
    });
  };
  const changePassword = async () => {
    fireEvent.change(screen.getByLabelText(strings.changePassword.current), { target: { value: 'Tam#12345' } });
    fireEvent.change(screen.getByLabelText(strings.changePassword.next), { target: { value: 'Moi#12345' } });
    fireEvent.change(screen.getByLabelText(strings.changePassword.confirm), { target: { value: 'Moi#12345' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.changePassword.submit }));
    });
  };

  beforeEach(() => {
    fetchMock.mockReset();
    loginAs = admin;
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return respond(200, {});
      if (url.pathname === '/api/auth/login') return respond(200, { role: loginAs.role, displayName: loginAs.displayName, mustChangePassword: loginAs.mustChangePassword, resetNotices: [] });
      if (url.pathname === '/api/auth/password') return new Response(null, { status: 204 });
      if (url.pathname === '/api/admin/accounts') return respond(200, { items: [], total: 0 });
      return respond(200, []);
    });
    vi.stubGlobal('fetch', fetchMock);
    setWidth(1280);
    sessionStore.reset();
    appShellStore.reset();
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-6/AC-145 admin bị buộc đổi mật khẩu mở /admin/hubs ở 1280: tới /change-password, chỉ có thanh trên logo và nút tài khoản, không khung quản trị, sidebar, bộ chuyển ứng dụng, thanh dưới, danh sách hub, lỗi 403; 0 lời gọi API quản trị', async () => {
    sessionStore.set(tempAdmin);
    const router = open('/admin/hubs');
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(router.state.location.pathname).toBe('/change-password');
    const bar = document.querySelector('header.session-bar')!;
    expect(document.querySelectorAll('header.session-bar')).toHaveLength(1);
    expect(Array.from(bar.querySelectorAll('button, a')).map((el) => el.getAttribute('data-session-part'))).toEqual(['brand', 'menu']);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(document.querySelector('.app-shell-menu, .app-bottom-nav, .view-row')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Hub' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(adminCalls()).toHaveLength(0);
  });

  it('SPEC-6/AC-146 admin bị buộc đổi mật khẩu ở 375: /admin/accounts rồi /admin/audit đều tới /change-password không thanh dưới, hàng chọn view, 0 lời gọi API quản trị; đổi xong về /login có câu "Mật khẩu đã được cập nhật…"; đăng nhập lại thì /admin rồi /admin/accounts, 0 lời gọi API audit', async () => {
    setWidth(375);
    sessionStore.set(tempAdmin);
    const router = open('/admin/accounts');
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(router.state.location.pathname).toBe('/change-password');
    await act(async () => {
      await router.navigate('/admin/audit');
    });
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(router.state.location.pathname).toBe('/change-password');
    expect(document.querySelector('.app-bottom-nav, .view-row')).toBeNull();
    expect(adminCalls()).toHaveLength(0);
    await changePassword();
    await screen.findByRole('heading', { name: strings.login.title });
    expect(router.state.location.pathname).toBe('/login');
    expect(screen.getByText('Mật khẩu đã được cập nhật. Hãy đăng nhập lại bằng mật khẩu mới.')).toBeTruthy();
    const visited = track(router);
    await signIn();
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(visited).toEqual(['/login', '/admin', '/admin/accounts']);
    expect(adminCalls().filter(([input]) => String(input).startsWith('/api/admin/audit'))).toHaveLength(0);
  });

  it('SPEC-6/AC-152 alias bị buộc đổi mật khẩu mở /admin/hubs: tới /change-password trong một lần chuyển (không qua /inbox), không menu quản trị, 0 lời gọi API quản trị', async () => {
    sessionStore.set({ ...alias, mustChangePassword: true });
    const router = createMemoryRouter(routes, { initialEntries: ['/admin/hubs'] });
    const visited = track(router);
    render(<RouterProvider router={router} />);
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(visited).toEqual(['/admin/hubs', '/change-password']);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(adminCalls()).toHaveLength(0);
  });

  it('SPEC-6/AC-172 (a) /admin/hubs mở khi chưa đăng nhập, đăng nhập bằng mật khẩu tạm, đổi mật khẩu, đăng nhập lại: /admin rồi /admin/accounts, không phải /admin/hubs; (b) /admin/audit mở sau lượt đổi thì đăng nhập xong mở /admin/audit', async () => {
    sessionStore.clear();
    const router = open('/admin/hubs');
    await screen.findByRole('heading', { name: strings.login.title });
    expect(router.state.location.pathname).toBe('/login');
    loginAs = tempAdmin;
    await signIn();
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(router.state.location.pathname).toBe('/change-password');
    await changePassword();
    await screen.findByRole('heading', { name: strings.login.title });
    expect(router.state.location.pathname).toBe('/login');
    loginAs = admin;
    const visited = track(router);
    await signIn();
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(visited).toEqual(['/login', '/admin', '/admin/accounts']);
    expect(adminCalls().filter(([input]) => String(input).startsWith('/api/admin/hubs'))).toHaveLength(0);
    // (b) đăng xuất rồi mở /admin/audit: đường quay lại mới được dùng.
    cleanup();
    sessionStore.clear();
    const second = open('/admin/audit');
    await screen.findByRole('heading', { name: strings.login.title });
    await signIn();
    await screen.findByRole('heading', { name: 'Nhật ký audit' });
    expect(second.state.location.pathname).toBe('/admin/audit');
  });
});
