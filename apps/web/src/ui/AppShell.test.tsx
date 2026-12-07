import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { createMemoryRouter, Link, useNavigate, useSearchParams } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { MailMenu } from '../mail/MailLayout';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppShell, appShellStore } from './AppShell';
import { FloatingAction } from './FloatingAction';
import { preferencesStore } from './preferences';
import { ViewRow } from './ViewRow';

// jsdom không nạp CSS: kích thước và màu kiểm qua luật CSS (e2e đo giá trị tính ra).
const uiCss = readFileSync(join(__dirname, 'ui.css'), 'utf8');
const tokensCss = readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
const sessionBarCss = readFileSync(join(__dirname, '..', 'auth', 'session-bar.css'), 'utf8');
const rule = (css: string, selector: string): string => {
  const match = css.match(new RegExp(`^${selector.replace(/[.[\]()*:']/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'));
  if (match === null) throw new Error(`thiếu luật ${selector}`);
  return match[1]!;
};

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

// Ô tìm như của Hộp thư: Enter thì tìm (ô rỗng không làm gì) và chuyển tới kết quả.
function SearchBox() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim() !== '') navigate(`/mail/search?q=${encodeURIComponent(query.trim())}`);
  };
  return (
    <form role="search" onSubmit={submit}>
      <input type="search" aria-label="Tìm thư" value={query} onChange={(event) => setQuery(event.target.value)} />
    </form>
  );
}
function Results() {
  return <h2>{`Kết quả cho "${useSearchParams()[0].get('q')}"`}</h2>;
}

// Khung thử: Hộp thư có ô tìm, menu (nút tạo, view), hàng chọn view và nút nổi; Lịch không có ô tìm.
const mailMenu = (
  <>
    <Link to="/mail/compose">Soạn thư</Link>
    <Link to="/inbox">Inbox</Link>
    <Link to="/mail/sent">Sent</Link>
  </>
);
const mailViewRow = (
  <ViewRow
    label="Chọn danh sách"
    items={[
      { to: '/inbox', label: 'Inbox' },
      { to: '/mail/sent', label: 'Sent' },
    ]}
  />
);
const composeFab = <FloatingAction label="Soạn thư" icon={<Plus aria-hidden="true" />} to="/mail/compose" />;
const mailShell = (heading: string, extra: { hideBottom?: boolean } = {}) => (
  <AppShell menuLabel="Các danh sách thư" menu={mailMenu} search={<SearchBox />} viewRow={mailViewRow} bottomActions={composeFab} {...extra}>
    <h2>{heading}</h2>
  </AppShell>
);
const shellRoutes = [
  { path: '/inbox', element: mailShell('Inbox') },
  { path: '/mail/search', element: (
    <AppShell menuLabel="Các danh sách thư" menu={mailMenu} search={<SearchBox />} viewRow={mailViewRow} bottomActions={composeFab}>
      <Results />
    </AppShell>
  ) },
  { path: '/mail/full', element: mailShell('Toàn màn hình', { hideBottom: true }) },
  { path: '/mail/:view', element: mailShell('Khác') },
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
    preferencesStore.set({ theme: 'system', lang: 'vi' });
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

  it('SPEC-5/AC-61 (phần shell, TK-32) alias ở /inbox 1280: sidebar có nút tạo "Soạn thư"; nền trang là token --page #fbf7f2', () => {
    setWidth(1280);
    open('/inbox');
    const menu = screen.getByRole('navigation', { name: 'Các danh sách thư' });
    expect(within(menu).getByRole('link', { name: 'Soạn thư' })).toBeTruthy();
    expect(tokensCss).toMatch(/:root\s*\{[^}]*--page:\s*#fbf7f2/);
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

  it('TK-38 (R-17, SPEC-5/AC-146): ẩn sidebar ở 1280, xuống 700 rồi về 1280 thì sidebar hiện và ☰ báo mở (trạng thái ẩn không giữ qua đổi bề rộng)', () => {
    const listeners = new Set<() => void>();
    let wide = true;
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() {
        return wide;
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    const resize = (value: boolean) => {
      wide = value;
      act(() => listeners.forEach((listener) => listener()));
    };
    open('/inbox');
    fireEvent.click(menuButton());
    expect(screen.queryByRole('navigation', { name: 'Các danh sách thư' })).toBeNull();
    resize(false);
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    resize(true);
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Các danh sách thư' })).toBeTruthy();
  });

  it('SPEC-5/AC-53 Lịch: thanh trên không có ô tìm ở 1280 và 375 (ở 375 cũng không có icon tìm); ☰ chỉ có ở 1280', () => {
    for (const width of [1280, 375]) {
      setWidth(width);
      open('/calendar');
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Tìm kiếm' })).toBeNull();
      expect(screen.queryByRole('button', { name: '☰' }) !== null).toBe(width === 1280);
      cleanup();
    }
  });

  it('SPEC-5/AC-55 ở 375 không có ☰ hay ngăn kéo; thanh dưới có ba mục Tab tới được, Enter chọn (liên kết), mục đang mở có aria-current="page"; Escape không đóng gì; không focus trap; bấm Lịch rồi Thư; nút Soạn thư nổi mở màn soạn thư', async () => {
    setWidth(375);
    const router = open('/inbox');
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const bottom = screen.getByRole('navigation', { name: 'Ứng dụng' });
    expect(bottom.classList.contains('app-bottom-nav')).toBe(true);
    const links = within(bottom).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')])).toEqual([
      ['Hộp thư', '/inbox', 'page'],
      ['Lịch', '/calendar', null],
      ['Drive', '/drive', null],
    ]);
    for (const link of links) {
      expect(link.querySelector('svg')?.getAttribute('width')).toBe('18');
      expect(link.tabIndex).toBeGreaterThanOrEqual(0);
    }
    // Không focus trap, Escape không đóng gì.
    links[1]!.focus();
    fireEvent.keyDown(links[1]!, { key: 'Escape' });
    expect(document.activeElement).toBe(links[1]);
    expect(bottom.hasAttribute('aria-modal')).toBe(false);

    await act(async () => {
      fireEvent.click(links[1]!);
    });
    await screen.findByRole('heading', { name: 'Lịch tuần' });
    expect(router.state.location.pathname).toBe('/calendar');
    expect(within(screen.getByRole('navigation', { name: 'Ứng dụng' })).getByRole('link', { name: 'Lịch' }).getAttribute('aria-current')).toBe('page');
    await act(async () => {
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Ứng dụng' })).getByRole('link', { name: 'Hộp thư' }));
    });
    await screen.findByRole('heading', { name: 'Inbox' });
    expect(router.state.location.pathname).toBe('/inbox');

    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Soạn thư' }));
    });
    expect(router.state.location.pathname).toBe('/mail/compose');
  });

  it('SPEC-5/AC-52 ở 375 không ngăn kéo hay ☰; bấm "Sent" ở hàng chọn view thì sang Sent với Sent đang chọn', async () => {
    setWidth(375);
    const router = open('/inbox');
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Không có sidebar: menu của ứng dụng không dựng ở 375.
    expect(screen.queryByRole('navigation', { name: 'Các danh sách thư' })).toBeNull();
    const row = screen.getByRole('navigation', { name: 'Chọn danh sách' });
    expect(within(row).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([
      ['Inbox', 'page'],
      ['Sent', null],
    ]);
    await act(async () => {
      fireEvent.click(within(row).getByRole('link', { name: 'Sent' }));
    });
    expect(router.state.location.pathname).toBe('/mail/sent');
    expect(within(screen.getByRole('navigation', { name: 'Chọn danh sách' })).getByRole('link', { name: 'Sent' }).getAttribute('aria-current')).toBe('page');
  });

  it('TK-38 (phần shell của SPEC-5/AC-02): ở 375: thanh dưới cố định 56px nhãn 11px, nút Soạn thư tròn nổi trên thanh dưới cách 16px; vùng nội dung có đệm đáy 56+16+nút nổi+16; ở 1280 không có thanh dưới, hàng chọn view hay nút nổi', () => {
    setWidth(375);
    open('/inbox');
    expect(rule(uiCss, '.app-bottom-nav')).toMatch(/position:\s*fixed/);
    expect(rule(uiCss, '.app-bottom-nav')).toMatch(/bottom:\s*0/);
    expect(rule(uiCss, '.app-bottom-nav')).toMatch(/height:\s*var\(--bottom-nav-height\)/);
    expect(rule(uiCss, '.app-bottom-nav .app-nav-label')).toMatch(/font-size:\s*11px/);
    expect(rule(uiCss, '.floating-action')).toMatch(/position:\s*fixed/);
    expect(rule(uiCss, '.floating-action')).toMatch(/bottom:\s*calc\(var\(--bottom-nav-height\) \+ var\(--space-4\)\)/);
    expect(rule(uiCss, '.floating-action')).toMatch(/right:\s*var\(--gutter\)/);
    expect(rule(uiCss, '.floating-action')).toMatch(/border-radius:\s*var\(--radius-pill\)/);
    expect(uiCss).toMatch(/\.app-shell-content\[data-bottom='nav'\]\s*\{[^}]*padding-bottom:\s*calc\(var\(--bottom-nav-height\) \+ var\(--space-4\)\)/);
    expect(uiCss).toMatch(/\.app-shell-content\[data-bottom='fab'\]\s*\{[^}]*padding-bottom:\s*calc\(var\(--bottom-nav-height\) \+ var\(--space-4\) \+ var\(--fab-size\) \+ var\(--space-4\)\)/);
    expect(document.querySelector('.app-shell-content')!.getAttribute('data-bottom')).toBe('fab');
    const fab = screen.getByRole('link', { name: 'Soạn thư' });
    expect(fab.classList.contains('floating-action')).toBe(true);
    expect(fab.querySelector('svg')).not.toBeNull();
    cleanup();

    setWidth(1280);
    open('/inbox');
    expect(document.querySelector('.app-bottom-nav')).toBeNull();
    expect(document.querySelector('.floating-action')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Chọn danh sách' })).toBeNull();
    expect(document.querySelector('.app-shell-content')!.hasAttribute('data-bottom')).toBe(false);
  });

  it('TK-38 (phần shell của SPEC-5/AC-130): hideBottom ẩn cả thanh dưới lẫn nút nổi và bỏ đệm đáy; không có hideBottom thì thanh dưới và nút nổi hiện', () => {
    setWidth(375);
    open('/mail/full');
    expect(document.querySelector('.app-bottom-nav')).toBeNull();
    expect(document.querySelector('.floating-action')).toBeNull();
    expect(document.querySelector('.app-shell-content')!.hasAttribute('data-bottom')).toBe(false);
    cleanup();
    open('/inbox');
    expect(document.querySelector('.app-bottom-nav')).not.toBeNull();
    expect(document.querySelector('.floating-action')).not.toBeNull();
  });

  it('TK-38 (phần shell của SPEC-5/AC-124): admin ở 375: thanh dưới có Hộp thư, Lịch, Drive mờ và "Quản trị" đang mở; không nút nổi; đệm đáy chỉ 56+16', () => {
    setWidth(375);
    sessionStore.set({ ...alias, address: 'qt@example.test', displayName: 'Cường', role: 'admin' });
    const router = createMemoryRouter([{ path: '/admin/*', element: <AppShell menuLabel="Quản trị" menu={<span>menu</span>}>nội dung</AppShell> }], { initialEntries: ['/admin/accounts'] });
    render(<RouterProvider router={router} />);
    const links = within(screen.getByRole('navigation', { name: 'Ứng dụng' })).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('aria-current'), a.getAttribute('aria-disabled')])).toEqual([
      ['Hộp thư', null, 'true'],
      ['Lịch', null, 'true'],
      ['Drive', null, 'true'],
      ['Quản trị', 'page', null],
    ]);
    expect(document.querySelector('.floating-action')).toBeNull();
    expect(document.querySelector('.app-shell-content')!.getAttribute('data-bottom')).toBe('nav');
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
  });

  it('TK-38 (SPEC-5/R-22, RZ-25): dưới 768px khung là cột flex, vùng nội dung nhận phần thừa còn hàng chọn view và thanh dung lượng giữ chiều cao tự nhiên', () => {
    const narrow = uiCss.match(/@media \(max-width: 767\.98px\) \{([\s\S]*?)\n\}\n/)![1]!;
    expect(narrow).toMatch(/\.app-shell \{[^}]*display:\s*flex;[^}]*flex-direction:\s*column/);
    expect(narrow).toMatch(/\.app-shell > \.app-shell-content \{[^}]*flex:\s*1 0 auto/);
  });

  it('SPEC-5/AC-135 ở 375: thanh trên một hàng gồm logo, icon tìm, nút tài khoản (không ☰, bộ chuyển ứng dụng, nút sáng/tối, ô tìm); bấm icon thì thanh tìm phủ lên thanh trên cao 52px, rộng hết khung nhìn, ô nhập có tiêu điểm, có nút đóng; gõ "kiem" và Enter thì tìm và thanh tìm đóng', async () => {
    setWidth(375);
    const router = open('/inbox');
    const bar = document.querySelector('header.session-bar') as HTMLElement;
    const order = () => Array.from(bar.querySelectorAll('button, a, input')).map((el) => el.getAttribute('aria-label') ?? el.querySelector('img')?.getAttribute('alt') ?? el.textContent);
    expect(order()).toEqual(['InApps', 'Tìm kiếm', 'NNguyen An▾']);
    expect(within(bar).queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chế độ sáng/tối' })).toBeNull();
    // Luôn một hàng: không có luật xuống hàng cho thanh trên, thanh tìm phủ tuyệt đối cao đúng 52px, rộng hết thanh.
    expect(uiCss).not.toMatch(/\.session-bar[^{]*\{[^}]*flex-wrap:\s*wrap/);
    expect(sessionBarCss).not.toMatch(/flex-wrap:\s*wrap/);
    const overlayCss = rule(uiCss, '.search-overlay');
    expect(overlayCss).toMatch(/position:\s*absolute/);
    expect(overlayCss).toMatch(/top:\s*0/);
    expect(overlayCss).toMatch(/left:\s*0/);
    expect(overlayCss).toMatch(/right:\s*0/);
    expect(overlayCss).toMatch(/height:\s*var\(--shell-bar-height\)/);

    fireEvent.click(within(bar).getByRole('button', { name: 'Tìm kiếm' }));
    const overlay = bar.querySelector('.search-overlay') as HTMLElement;
    expect(overlay).not.toBeNull();
    const input = within(overlay).getByRole('searchbox', { name: 'Tìm thư' });
    expect(document.activeElement).toBe(input);
    expect(within(overlay).getByRole('button', { name: 'Đóng' })).toBeTruthy();
    expect(document.querySelectorAll('header')).toHaveLength(1);

    fireEvent.change(input, { target: { value: 'kiem' } });
    await act(async () => {
      fireEvent.submit(input.closest('form')!);
    });
    expect(router.state.location.pathname + router.state.location.search).toBe('/mail/search?q=kiem');
    expect(bar.querySelector('.search-overlay')).toBeNull();
    expect(order()).toEqual(['InApps', 'Tìm kiếm', 'NNguyen An▾']);
  });

  it('SPEC-5/AC-144 ở 375: nút đóng và Esc khi ô rỗng đóng thanh tìm; gõ "kiem" rồi Enter thì thanh tìm đóng, vùng nội dung hiện "Kết quả cho "kiem"", ô trên cùng không hiện từ khóa; thanh trên luôn trở lại một hàng', async () => {
    setWidth(375);
    open('/inbox');
    const bar = document.querySelector('header.session-bar') as HTMLElement;
    const openSearch = () => fireEvent.click(within(bar).getByRole('button', { name: 'Tìm kiếm' }));
    const oneRow = () => {
      expect(bar.querySelector('.search-overlay')).toBeNull();
      expect(Array.from(bar.querySelectorAll('button, a, input')).map((el) => el.getAttribute('aria-label') ?? el.querySelector('img')?.getAttribute('alt') ?? el.textContent)).toEqual(['InApps', 'Tìm kiếm', 'NNguyen An▾']);
    };

    openSearch();
    fireEvent.click(within(bar).getByRole('button', { name: 'Đóng' }));
    oneRow();

    openSearch();
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    oneRow();

    openSearch();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'kiem' } });
    await act(async () => {
      fireEvent.submit(screen.getByRole('searchbox').closest('form')!);
    });
    await screen.findByRole('heading', { name: 'Kết quả cho "kiem"' });
    oneRow();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('SPEC-5/AC-144 (biên, R-12) Enter khi ô rỗng hay chỉ có dấu cách không đóng thanh tìm và không chuyển trang', async () => {
    setWidth(375);
    const router = open('/inbox');
    fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '   ' } });
    await act(async () => {
      fireEvent.submit(screen.getByRole('searchbox').closest('form')!);
    });
    expect(screen.getByRole('searchbox')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/inbox');
  });

  it('SPEC-5/AC-136 ở 375 thanh trên không có nút sáng/tối (ở 1280 có); mở menu tài khoản chọn "Tối" ở nhóm "Giao diện" thì giao diện Tối áp ngay (nền trang --page #191614) và menu đánh dấu "Tối"', () => {
    setWidth(1280);
    open('/inbox');
    expect(screen.getByRole('button', { name: 'Chế độ sáng/tối' })).toBeTruthy();
    cleanup();

    setWidth(375);
    open('/inbox');
    expect(screen.queryByRole('button', { name: 'Chế độ sáng/tối' })).toBeNull();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    fireEvent.click(document.querySelector('[data-session-part="menu"]') as HTMLElement);
    const theme = screen.getByRole('group', { name: 'Giao diện' });
    fireEvent.click(within(theme).getByRole('menuitemradio', { name: /Tối/ }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(tokensCss).toMatch(/:root\[data-theme='dark'\]\s*\{[^}]*--page:\s*#191614/);
    // Chọn xong menu đóng; mở lại thì "Tối" được đánh dấu.
    if (screen.queryByRole('menu') === null) fireEvent.click(document.querySelector('[data-session-part="menu"]') as HTMLElement);
    expect(within(screen.getByRole('group', { name: 'Giao diện' })).getByRole('menuitemradio', { name: /Tối/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Chế độ sáng/tối' })).toBeNull();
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
