import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { mailRoutes } from '../mail/mail-routes';
import { routes } from '../routes';
import { appShellStore } from '../ui/AppShell';
import { preferencesStore } from '../ui/preferences';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Bề rộng: jsdom không có CSS; khung đọc matchMedia('(min-width: 768px)').
const setWidth = (width: number) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

// SPEC-6/R-01 (5.0.0): bảy mục menu quản trị theo thứ tự (UI-02..UI-08).
const MENU = ['Tài khoản', 'Hub', 'Nâng cấp alias', 'Chuyển nhân viên thành alias', 'Thông báo', 'Đối soát', 'Nhật ký audit'];
const HINT = 'Tài khoản admin không có hộp thư, lịch hay Drive.';
const appsNav = () => screen.getByRole('navigation', { name: strings.drive.apps });
// Ở 1280 là sidebar, ở 375 là hàng chọn view: cả hai là <nav> tên "Quản trị" và chỉ một cái có mặt.
const adminMenu = () => screen.getByRole('navigation', { name: 'Quản trị' });
const rowLabels = () => within(adminMenu()).getAllByRole('link').map((link) => link.textContent);
const bottomItems = () => Array.from(appsNav().querySelectorAll('.app-nav-item')).map((item) => item.querySelector('.app-nav-label')!.textContent);
const cuong = { ...admin, displayName: 'Cường' } as const;
const adminCalls = (fetchMock: ReturnType<typeof vi.fn>, prefix = '/api/admin') => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname.startsWith(prefix));

// PLAN-7/TK-11, TK-36, SPEC-6/R-01, R-12, R-26: khung quản trị 5.0.0 trong AppShell (shell 1.5; số đo 220px, 60px, 56px và màu nằm ở e2e/admin-shell.spec.ts vì jsdom không có CSS).
describe('khung quản trị (PLAN-7/TK-11, TK-36)', () => {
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

  it('SPEC-5/AC-149 admin không bị buộc đổi mật khẩu, 1280: /change-password rồi /security-history có sidebar Quản trị bảy mục, không có sidebar Hộp thư', async () => {
    sessionStore.set(admin);
    for (const [path, heading] of [['/change-password', 'Đổi mật khẩu'], ['/security-history', 'Lịch sử bảo mật']] as const) {
      fetchMock.mockImplementation(async () => respond(200, []));
      const { container } = open(path);
      await screen.findByRole('heading', { name: heading });
      expect(rowLabels()).toEqual(MENU);
      expect(container.querySelector('header.session-bar')).not.toBeNull();
      expect(screen.queryByRole('navigation', { name: strings.mailView.navLabel })).toBeNull();
      cleanup();
    }
  });

  it('SPEC-6/AC-01 admin "Cường" ở 1280 mở /admin: /admin/accounts, ☰ bên trái logo, "Quản trị" là mục mở của bộ chuyển ứng dụng, avatar C, sidebar bảy mục, không cột icon, không ô tìm, không ba thẻ lớn; admin "đào" avatar Đ', async () => {
    sessionStore.set(cuong);
    const { router, container } = open('/admin');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
    expect(rowLabels()).toEqual(MENU);
    expect(container.querySelector('.avatar')!.textContent).toBe('C');
    const toggle = screen.getByRole('button', { name: '☰' });
    expect(toggle.compareDocumentPosition(container.querySelector('a.session-bar-brand')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('.app-shell-rail')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(container.querySelector('a.admin-card')).toBeNull();
    cleanup();
    sessionStore.set({ ...admin, displayName: 'đào' });
    open('/admin');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(document.querySelector('.avatar')!.textContent).toBe('Đ');
  });

  it('SPEC-6/AC-03 ở /admin/accounts "Tài khoản" là trang hiện tại, sáu mục còn lại không; tiêu đề trang "Tài khoản"', async () => {
    sessionStore.set(admin);
    open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    const current = within(adminMenu()).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Tài khoản']);
  });

  it('SPEC-6/AC-40 ở /admin/hubs "Hub" là trang hiện tại, "Tài khoản" không: ở 1280 sidebar bảy mục, ở 375 hàng chọn view bảy mục', async () => {
    sessionStore.set(admin);
    for (const width of [1280, 375]) {
      setWidth(width);
      open('/admin/hubs');
      await screen.findByRole('heading', { name: 'Hub' });
      const links = within(adminMenu()).getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual(MENU);
      expect(links.filter((link) => link.getAttribute('aria-current') === 'page').map((link) => link.textContent)).toEqual(['Hub']);
      cleanup();
    }
  });

  it('SPEC-6/AC-57 admin ở /admin/hubs bấm mục "Quản trị" của bộ chuyển ứng dụng thì /admin/accounts mở, "Quản trị" là mục mở, sidebar là menu quản trị bảy mục', async () => {
    sessionStore.set(admin);
    const { router } = open('/admin/hubs');
    await screen.findByRole('heading', { name: 'Hub' });
    fireEvent.click(within(appsNav()).getByRole('link', { name: 'Quản trị' }));
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
    expect(within(adminMenu()).getAllByRole('link').map((link) => link.textContent)).toEqual(MENU);
  });

  it('SPEC-6/AC-58 phiên alias ở /inbox: bộ chuyển ứng dụng (1280) và thanh dưới (375) không có "Quản trị"', async () => {
    sessionStore.set(alias);
    for (const width of [1280, 375]) {
      setWidth(width);
      open('/inbox');
      await screen.findByRole('navigation', { name: strings.drive.apps });
      expect(within(appsNav()).queryByText('Quản trị')).toBeNull();
      expect(bottomItems()).toEqual(['Hộp thư', 'Lịch', 'Drive']);
      cleanup();
    }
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

  it('SPEC-6/AC-128 admin ở /admin/accounts rộng 375: thanh dưới có bốn mục, ba mục đầu mờ; bấm Hộp thư, Lịch, Drive, Drive lại không đổi trang, mỗi lần đúng một chú thích đang hiện; không ☰, không ngăn kéo', async () => {
    setWidth(375);
    sessionStore.set(admin);
    const { router } = open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(bottomItems()).toEqual(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    const items = Array.from(appsNav().querySelectorAll('.app-nav-item'));
    expect(items.slice(0, 3).map((item) => item.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const shown = () => Array.from(document.querySelectorAll('.app-nav-note[data-open]')).map((note) => note.textContent);
    expect(shown()).toEqual([]);
    for (const index of [0, 1, 2, 2]) {
      fireEvent.click(items[index]!);
      expect(router.state.location.pathname).toBe('/admin/accounts');
      expect(shown()).toEqual([HINT]);
    }
  });

  it('SPEC-6/AC-02 admin "Cường" ở 375 mở /admin/accounts: không sidebar, ngăn kéo, ☰, nút nổi; avatar C; hàng chọn view bảy mục, "Tài khoản" là trang hiện tại; thanh dưới bốn mục, "Quản trị" đang mở; bấm "Hub" thì /admin/hubs mở và "Hub" là trang hiện tại', async () => {
    setWidth(375);
    sessionStore.set(cuong);
    const { router, container } = open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(container.querySelector('.avatar')!.textContent).toBe('C');
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(container.querySelector('.app-shell-menu, .app-shell-rail, .floating-action')).toBeNull();
    expect(container.querySelector('.view-row')).toBe(adminMenu());
    expect(rowLabels()).toEqual(MENU);
    expect(within(adminMenu()).getByRole('link', { name: 'Tài khoản' }).getAttribute('aria-current')).toBe('page');
    expect(bottomItems()).toEqual(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(adminMenu()).getByRole('link', { name: 'Hub' }));
    await screen.findByRole('heading', { name: 'Hub' });
    expect(router.state.location.pathname).toBe('/admin/hubs');
    const current = within(adminMenu()).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent)).toEqual(['Hub']);
  });

  it('SPEC-6/AC-173 admin không bị buộc đổi mật khẩu ở 1280: /admin/hubs bấm ☰ ẩn sidebar rồi mở /change-password và /security-history: "Quản trị" là mục mở, sidebar vẫn ẩn; bấm ☰ thì sidebar bảy mục không mục nào là trang hiện tại; ở 375 /change-password có hàng chọn view bảy mục không mục nào là trang hiện tại và thanh dưới bốn mục với "Quản trị" đang mở', async () => {
    fetchMock.mockImplementation(async (input) => (new URL(String(input), 'http://web.test').pathname === '/api/admin/hubs' ? respond(200, { items: [] }) : respond(200, [])));
    sessionStore.set(admin);
    const { router, container } = open('/admin/hubs');
    await screen.findByRole('heading', { name: 'Hub' });
    fireEvent.click(screen.getByRole('button', { name: '☰' }));
    expect(container.querySelector('.app-shell-menu')).toBeNull();
    for (const path of ['/change-password', '/security-history']) {
      await act(async () => {
        await router.navigate(path);
      });
      await screen.findByRole('heading', { name: path === '/change-password' ? strings.changePassword.title : strings.securityHistory.title });
      expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
      expect(container.querySelector('.app-shell-menu')).toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: '☰' }));
    expect(rowLabels()).toEqual(MENU);
    expect(within(adminMenu()).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')).toHaveLength(0);
    cleanup();
    setWidth(375);
    appShellStore.reset();
    open('/change-password');
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(rowLabels()).toEqual(MENU);
    expect(within(adminMenu()).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')).toHaveLength(0);
    expect(bottomItems()).toEqual(['Hộp thư', 'Lịch', 'Drive', 'Quản trị']);
    expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
  });

  it('SPEC-6/AC-141 admin ở /admin/hubs rộng 375 bấm "Quản trị" ở thanh dưới: /admin/accounts mở, "Quản trị" vẫn là mục mở, "Tài khoản" là trang hiện tại của hàng chọn view', async () => {
    setWidth(375);
    sessionStore.set(admin);
    const { router } = open('/admin/hubs');
    await screen.findByRole('heading', { name: 'Hub' });
    fireEvent.click(within(appsNav()).getByRole('link', { name: 'Quản trị' }));
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    expect(within(appsNav()).getByRole('link', { name: 'Quản trị' }).getAttribute('aria-current')).toBe('page');
    expect(within(adminMenu()).getByRole('link', { name: 'Tài khoản' }).getAttribute('aria-current')).toBe('page');
  });

  it('SPEC-6/AC-138 admin ở 375 mở /admin/conversions: hàng chọn view có bảy nhãn tiếng Việt (gồm "Chuyển nhân viên thành alias"); tiếng Anh là "Accounts", "Hubs", "Alias upgrades", "Employee to alias", "Announcements", "Reconciliation", "Audit log" và "Employee to alias" là trang hiện tại', async () => {
    setWidth(375);
    sessionStore.set(admin);
    open('/admin/conversions');
    await screen.findByRole('heading', { name: 'Chuyển nhân viên thành alias' });
    expect(rowLabels()).toEqual(MENU);
    expect(within(adminMenu()).getByRole('link', { name: 'Chuyển nhân viên thành alias' }).getAttribute('aria-current')).toBe('page');
    cleanup();
    preferencesStore.set({ theme: 'system', lang: 'en' });
    try {
      open('/admin/conversions');
      await screen.findByRole('heading', { name: 'Employee to alias' });
      const row = document.querySelector<HTMLElement>('.view-row')!;
      expect(within(row).getAllByRole('link').map((link) => link.textContent)).toEqual(['Accounts', 'Hubs', 'Alias upgrades', 'Employee to alias', 'Announcements', 'Reconciliation', 'Audit log']);
      expect(within(row).getByRole('link', { name: 'Employee to alias' }).getAttribute('aria-current')).toBe('page');
    } finally {
      preferencesStore.set({ theme: 'system', lang: 'vi' });
    }
  });

  it('SPEC-6/AC-139 admin ở 375: bấm Thư rồi bấm vùng nội dung thì chú thích tắt và cú bấm đó không kích hoạt gì; bấm Lịch rồi Esc tắt; bấm Drive rồi bấm "Quản trị" chỉ tắt chú thích, 0 lời gọi API danh sách thêm', async () => {
    setWidth(375);
    sessionStore.set(admin);
    const { router } = open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    const items = Array.from(appsNav().querySelectorAll('.app-nav-item'));
    const shown = () => document.querySelectorAll('.app-nav-note[data-open]').length;
    const listCalls = () => adminCalls(fetchMock, '/api/admin/accounts').length;
    fireEvent.click(items[0]!);
    expect(shown()).toBe(1);
    const hubLink = within(adminMenu()).getByRole('link', { name: 'Hub' });
    fireEvent.pointerDown(hubLink);
    fireEvent.click(hubLink, { detail: 1 });
    expect(shown()).toBe(0);
    expect(router.state.location.pathname).toBe('/admin/accounts');
    fireEvent.click(items[1]!);
    expect(shown()).toBe(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(shown()).toBe(0);
    fireEvent.click(items[2]!);
    expect(shown()).toBe(1);
    const calls = listCalls();
    const adminItem = within(appsNav()).getByRole('link', { name: 'Quản trị' });
    fireEvent.pointerDown(adminItem);
    fireEvent.click(adminItem, { detail: 1 });
    expect(shown()).toBe(0);
    expect(listCalls()).toBe(calls);
    // Cú bấm sau đó kích hoạt bình thường.
    fireEvent.click(hubLink, { detail: 1 });
    await screen.findByRole('heading', { name: 'Hub' });
    expect(router.state.location.pathname).toBe('/admin/hubs');
  });

  it('SPEC-6/AC-139 admin ở 375: bấm chính dòng chú thích thì dòng tắt', async () => {
    setWidth(375);
    sessionStore.set(admin);
    open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    const items = Array.from(appsNav().querySelectorAll('.app-nav-item'));
    const shown = () => document.querySelectorAll('.app-nav-note[data-open]').length;
    fireEvent.click(items[0]!);
    expect(shown()).toBe(1);
    const note = document.querySelector<HTMLElement>('.app-nav-note[data-open]')!;
    fireEvent.pointerDown(note);
    fireEvent.click(note, { detail: 1 });
    expect(shown()).toBe(0);
  });

  it('SPEC-6/AC-139 admin ở 375: khi dòng hiện, mousedown vào ô nhập hay <select> bị chặn (không focus, không mở danh sách) và click đầu không kích hoạt gì; sau khi dòng tắt thì mousedown không bị chặn; pointercancel không để cờ treo', async () => {
    setWidth(375);
    sessionStore.set(admin);
    open('/admin/accounts');
    await screen.findByRole('heading', { name: 'Tài khoản' });
    const items = Array.from(appsNav().querySelectorAll('.app-nav-item'));
    const shown = () => document.querySelectorAll('.app-nav-note[data-open]').length;
    const input = document.body.appendChild(document.createElement('input'));
    const select = document.body.appendChild(document.createElement('select'));
    const onClick = vi.fn();
    input.addEventListener('click', onClick);
    select.addEventListener('click', onClick);
    try {
      for (const field of [input, select]) {
        fireEvent.click(items[0]!);
        expect(shown()).toBe(1);
        fireEvent.pointerDown(field);
        expect(fireEvent.mouseDown(field)).toBe(false);
        fireEvent.click(field, { detail: 1 });
        expect(shown()).toBe(0);
        expect(onClick).not.toHaveBeenCalled();
        // Dòng đã tắt: mousedown và click đi qua bình thường.
        fireEvent.pointerDown(field);
        expect(fireEvent.mouseDown(field)).toBe(true);
        fireEvent.click(field, { detail: 1 });
        expect(onClick).toHaveBeenCalledTimes(1);
        onClick.mockClear();
      }
      // Chạm để cuộn: pointercancel xoá cờ nên mousedown sau đó không bị chặn.
      fireEvent.click(items[0]!);
      expect(shown()).toBe(1);
      fireEvent.pointerDown(input);
      fireEvent.pointerCancel(input);
      expect(fireEvent.mouseDown(input)).toBe(true);
    } finally {
      input.remove();
      select.remove();
    }
  });

  it('SPEC-6/AC-140 admin tiếng Anh ở 375: focus Lịch hiện đúng một chú thích "Admin accounts don\'t have mail, calendar or Drive.", focus sang Quản trị thì tắt; ba mục mờ vẫn nhận focus', async () => {
    setWidth(375);
    preferencesStore.set({ theme: 'system', lang: 'en' });
    try {
      sessionStore.set(admin);
      open('/admin/accounts');
      await screen.findByRole('heading', { name: 'Accounts' });
      const items = Array.from(document.querySelectorAll<HTMLElement>('.app-bottom-nav .app-nav-item'));
      const notes = () => Array.from(document.querySelectorAll('.app-nav-note[data-open]')).map((note) => note.textContent);
      act(() => items[1]!.focus());
      expect(document.activeElement).toBe(items[1]);
      expect(notes()).toEqual(["Admin accounts don't have mail, calendar or Drive."]);
      act(() => items[3]!.focus());
      expect(notes()).toEqual([]);
      for (const item of items.slice(0, 3)) expect(item.tabIndex).toBe(0);
    } finally {
      preferencesStore.set({ theme: 'system', lang: 'vi' });
    }
  });

  it('SPEC-6/AC-136 admin ở /admin/hubs rộng 1280: bấm ☰ thì sidebar ẩn và ☰ báo đóng; sang /admin/accounts bằng "Quản trị" sidebar vẫn ẩn; bấm ☰ lần nữa thì sidebar hiện và ☰ báo mở; ở 375 không có ☰', async () => {
    sessionStore.set(admin);
    open('/admin/hubs');
    await screen.findByRole('heading', { name: 'Hub' });
    const toggle = () => screen.getByRole('button', { name: '☰' });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle());
    expect(screen.queryByRole('navigation', { name: 'Quản trị' })).toBeNull();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(within(appsNav()).getByRole('link', { name: 'Quản trị' }));
    await screen.findByRole('heading', { name: 'Tài khoản' });
    expect(screen.queryByRole('navigation', { name: 'Quản trị' })).toBeNull();
    fireEvent.click(toggle());
    expect(rowLabels()).toEqual(MENU);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    cleanup();
    setWidth(375);
    open('/admin/hubs');
    await screen.findByRole('heading', { name: 'Hub' });
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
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
