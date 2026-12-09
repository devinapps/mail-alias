import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfig } from '../config/runtime-config';
import { strings } from '../i18n/vi';
import { routes } from '../routes';
import { sessionStore } from './session-store';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
const mustChange = { ...alias, mustChangePassword: true, resetNotices: [] } as const;
const rules = strings.changePassword.rules;

// SPEC-5/R-09 (1.0.0): Lịch sử bảo mật, Đổi mật khẩu, Đăng xuất nằm trong menu tài khoản; mở menu trước khi bấm mục.
const openAccountMenu = () => fireEvent.click(document.querySelector('[data-session-part="menu"]') as HTMLElement);

describe('màn hình đổi mật khẩu', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let passwordResponse: () => Response = () => new Response(null, { status: 204 });
  let loginResponse: () => Response = () => json({}, 500);

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      if (String(input) === '/config.json') return json({ supportContactEmail: 'it@example.test' });
      if (String(input) === '/api/auth/password') return passwordResponse();
      if (String(input) === '/api/auth/login') return loginResponse();
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);
    resetRuntimeConfig();
    sessionStore.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const posted = (path: string) => fetchMock.mock.calls.filter(([url, init]) => String(url) === path && init?.method === 'POST');
  const open = (session: typeof alias | typeof mustChange, path = '/change-password') => {
    sessionStore.set(session);
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const fill = (current: string, next: string, confirm: string) => {
    type(strings.changePassword.current, current);
    type(strings.changePassword.next, next);
    type(strings.changePassword.confirm, confirm);
  };
  const submit = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.changePassword.submit }));
    });
  };

  it('SPEC-1/AC-20 xác nhận khác mật khẩu mới thì báo lỗi và không gửi request nào', async () => {
    open(alias);
    fill('Cu#12345', 'Moi#12345', 'Khac#12345');
    await submit();

    expect(screen.getByRole('alert').textContent).toContain(strings.changePassword.errors.mismatch);
    expect(posted('/api/auth/password')).toHaveLength(0);
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });
  });

  it('SPEC-1/AC-06 máy chủ từ chối "abc123" thì giao diện hiện đúng từng luật vi phạm', async () => {
    passwordResponse = () => json({ code: 'PASSWORD_POLICY', details: { violations: ['too_short', 'missing_uppercase', 'missing_special'] } }, 400);
    open(alias);
    fill('Cu#12345', 'abc123', 'abc123');
    await submit();

    const alert = screen.getByRole('alert');
    expect(within(alert).getAllByRole('listitem').map((item) => item.textContent)).toEqual([rules.too_short, rules.missing_uppercase, rules.missing_special]);
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });
  });

  it('SPEC-1/AC-06 gõ mật khẩu mới thì từng luật hiện đạt hay chưa đạt ngay khi gõ, chưa gửi request', () => {
    open(alias);
    type(strings.changePassword.next, 'abc123');

    const state = (text: string) => screen.getByText(text).closest('li')?.getAttribute('data-met');
    expect(state(rules.too_short)).toBe('false');
    expect(state(rules.missing_uppercase)).toBe('false');
    expect(state(rules.missing_special)).toBe('false');
    expect(state(rules.missing_lowercase)).toBe('true');
    expect(state(rules.missing_digit)).toBe('true');
    // Trạng thái phải nhìn thấy được, không chỉ nằm trong thuộc tính.
    expect(screen.getByText(rules.too_short).closest('li')?.textContent).toContain(strings.changePassword.unmet);
    expect(screen.getByText(rules.missing_lowercase).closest('li')?.textContent).toContain(strings.changePassword.met);
    expect(posted('/api/auth/password')).toHaveLength(0);
  });

  it('DSN-1/RZ-11 mật khẩu hiện tại sai (400, không phải 401) hiện câu lỗi và giữ phiên', async () => {
    passwordResponse = () => json({ code: 'CURRENT_PASSWORD_INCORRECT' }, 400);
    open(alias);
    fill('Sai#12345', 'Moi#12345', 'Moi#12345');
    await submit();

    expect(screen.getByRole('alert').textContent).toContain(strings.changePassword.errors.currentIncorrect);
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });
    expect(screen.getByRole('heading', { name: strings.changePassword.title })).toBeTruthy();
  });

  it('SPEC-1/R-11 mật khẩu mới trùng mật khẩu hiện tại hiện câu lỗi riêng', async () => {
    passwordResponse = () => json({ code: 'PASSWORD_UNCHANGED' }, 400);
    open(alias);
    fill('Cu#12345', 'Cu#12345', 'Cu#12345');
    await submit();

    expect(screen.getByRole('alert').textContent).toContain(strings.changePassword.errors.unchanged);
    expect(sessionStore.get()).toEqual({ kind: 'active', session: alias });
  });

  it('SPEC-1/AC-16 đổi xong: phía trình duyệt về trang đăng nhập với câu tiếng Việt của "Password updated", phiên đã xóa', async () => {
    passwordResponse = () => new Response(null, { status: 204 });
    open(alias);
    fill('Cu#12345', 'Moi#12345', 'Moi#12345');
    await submit();

    await waitFor(() => expect(screen.getByRole('heading', { name: strings.login.title })).toBeTruthy());
    expect(screen.getByRole('status').textContent).toContain(strings.login.passwordUpdated);
    expect(sessionStore.get()).toEqual({ kind: 'anonymous' });
    const [, init] = posted('/api/auth/password')[0];
    expect(JSON.parse(String(init?.body))).toEqual({ currentPassword: 'Cu#12345', newPassword: 'Moi#12345' });
  });

  it('SPEC-1/AC-27 đăng nhập bằng mật khẩu tạm tới thẳng màn hình đổi mật khẩu; Inbox và khu admin đưa về lại đó', async () => {
    loginResponse = () => json({ role: 'alias', displayName: 'Nguyen An', mustChangePassword: true, resetNotices: [] });
    const router = createMemoryRouter(routes, { initialEntries: ['/login'] });
    render(<RouterProvider router={router} />);
    fireEvent.change(screen.getByLabelText(strings.login.address), { target: { value: alias.address } });
    fireEvent.change(screen.getByLabelText(strings.login.password), { target: { value: 'Tam#12345' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.login.submit }));
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/change-password'));
    expect(screen.getByRole('heading', { name: strings.changePassword.title })).toBeTruthy();

    for (const path of ['/inbox', '/admin', '/', '/khong-co']) {
      await act(async () => {
        await router.navigate(path);
      });
      await waitFor(() => expect(router.state.location.pathname).toBe('/change-password'));
    }
    openAccountMenu();
    expect(screen.getByRole('menuitem', { name: strings.logout.button })).toBeTruthy();
  });

  it('SPEC-1/AC-72 mật khẩu tạm của admin đặt cho tài khoản bị khóa: đăng nhập xong dẫn tới màn hình đổi mật khẩu', async () => {
    loginResponse = () => json({ role: 'admin', displayName: 'Quan Tri', mustChangePassword: true, resetNotices: [] });
    const router = createMemoryRouter(routes, { initialEntries: ['/login'] });
    render(<RouterProvider router={router} />);
    fireEvent.change(screen.getByLabelText(strings.login.address), { target: { value: 'qt@example.test' } });
    fireEvent.change(screen.getByLabelText(strings.login.password), { target: { value: 'Tam#12345' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.login.submit }));
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/change-password'));
  });

  it('SPEC-1/AC-79 trang đăng nhập, đổi mật khẩu và thông báo sau khi đổi không còn chuỗi tiếng Anh của bản gốc', async () => {
    const english = ['Password updated', 'Forgot password? Contact your admin', 'not set up correctly, contact your admin'];
    const shown: string[] = [];

    sessionStore.clear();
    const login = createMemoryRouter(routes, { initialEntries: ['/login'] });
    const first = render(<RouterProvider router={login} />);
    shown.push(document.body.textContent ?? '');
    first.unmount();

    open(alias);
    shown.push(document.body.textContent ?? '');
    fill('Cu#12345', 'Moi#12345', 'Moi#12345');
    await submit();
    await waitFor(() => expect(screen.getByRole('heading', { name: strings.login.title })).toBeTruthy());
    shown.push(document.body.textContent ?? '');

    for (const text of shown) for (const phrase of english) expect(text).not.toContain(phrase);
    expect(shown[2]).toContain(strings.login.passwordUpdated);
    expect(strings.login.errors.notSetUp).toBe('Tài khoản chưa thiết lập đúng, liên hệ admin.');
  });

  // PLAN-8/TK-02, SPEC-7/R-03: thẻ biểu mẫu, danh sách yêu cầu có dấu, banner lỗi và viền ô theo trường.
  it('SPEC-7/AC-06 thẻ đổi mật khẩu: ba ô, bảy yêu cầu và nút chính nằm trong thẻ; thanh phiên ở đầu trang', () => {
    open(alias);
    const card = document.querySelector('main.auth-page > .auth-card')!;
    expect(card).not.toBeNull();
    expect(card.querySelector('h1')!.textContent).toBe(strings.changePassword.title);
    expect(card.querySelectorAll('input')).toHaveLength(3);
    expect(card.querySelectorAll('#password-rules li')).toHaveLength(7);
    const submitButton = card.querySelector('button[type="submit"]')!;
    expect(submitButton.getAttribute('data-variant')).toBe('primary');
    expect(submitButton.className).toContain('auth-submit');
    expect(card.querySelector('form')!.className).toContain('auth-form');
    expect(document.querySelector('header.session-bar')).not.toBeNull();
    // SPEC-7/R-01 (design system 1.4): thẻ bo 8px, ô và nút bo 6px; jsdom không nạp CSS nên kiểm luật CSS.
    const tokens = readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
    const form = readFileSync(join(__dirname, 'auth-form.css'), 'utf8');
    const ui = readFileSync(join(__dirname, '..', 'ui', 'ui.css'), 'utf8');
    expect(tokens).toMatch(/--radius-card:\s*16px/);
    expect(tokens).toMatch(/--radius-control:\s*10px/);
    expect(form).toMatch(/\.auth-card\s*\{[^}]*border-radius:\s*var\(--radius-card\)/);
    expect(form).toMatch(/\.auth-form input\s*\{[^}]*border-radius:\s*var\(--radius-control\)/);
    expect(ui).toMatch(/\.ui-button\s*\{[^}]*border-radius:\s*var\(--radius-control\)/);
  });


  // PLAN-8/TK-09, SPEC-7/R-08, SRC-158#L81-L92: chế độ Tối của màn hình dùng token tối của PLAN-6/TK-41, không thêm CSS riêng; jsdom không nạp CSS nên kiểm giá trị token và luật dùng token.
  const darkValues = (): Record<string, string> => {
    const tokens = readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
    const block = tokens.split(/\n(?=\S)/).find((b) => b.startsWith(":root[data-theme='dark'] {"))!;
    return Object.fromEntries([...block.matchAll(/--([a-z-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
  };

  it('SPEC-7/AC-21 chế độ Tối: dấu ✗ màu danger #d9867b và dấu ✓ màu accent #dcb8a4 qua token, không CSS tối riêng', () => {
    const dark = darkValues();
    expect([dark.danger, dark.accent]).toEqual(['#d9867b', '#dcb8a4']);
    const form = readFileSync(join(__dirname, 'auth-form.css'), 'utf8');
    expect(form).toMatch(/\.auth-rules li\[data-met='true'\] span\s*\{[^}]*color:\s*var\(--accent\)/);
    expect(form).toMatch(/\.auth-rules li\[data-met='false'\] span\s*\{[^}]*color:\s*var\(--danger\)/);
    expect(form).not.toMatch(/prefers-color-scheme|data-theme/);
    expect(strings.changePassword.met).toBe('✓');
    expect(strings.changePassword.unmet).toBe('✗');
  });

  it('SPEC-7/AC-07 gõ "Abcdef1": hai yêu cầu chưa đạt có dấu ✗, năm yêu cầu còn lại có dấu ✓', () => {
    open(alias);
    type(strings.changePassword.next, 'Abcdef1');
    const items = [...document.querySelectorAll('#password-rules li')];
    const unmet = items.filter((item) => item.getAttribute('data-met') === 'false');
    expect(unmet.map((item) => item.textContent)).toEqual([`${strings.changePassword.unmet} ${rules.too_short}`, `${strings.changePassword.unmet} ${rules.missing_special}`]);
    const met = items.filter((item) => item.getAttribute('data-met') === 'true');
    expect(met).toHaveLength(5);
    for (const item of met) expect(item.textContent).toContain(strings.changePassword.met);
  });

  it('SPEC-7/AC-08 gõ "Abcdef1!" (đúng 8 ký tự): cả bảy yêu cầu có dấu ✓', () => {
    open(alias);
    type(strings.changePassword.next, 'Abcdef1!');
    const items = [...document.querySelectorAll('#password-rules li')];
    expect(items).toHaveLength(7);
    for (const item of items) {
      expect(item.getAttribute('data-met')).toBe('true');
      expect(item.textContent).toContain(strings.changePassword.met);
    }
  });

  it('SPEC-7/AC-09 nhập lại không khớp: banner lỗi, ô nhập lại có aria-invalid, không gửi request nào', async () => {
    open(alias);
    fill('Cu#12345', 'Abcdef1!', 'Abcdef1?');
    await submit();
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe(strings.changePassword.errors.mismatch);
    expect(alert.className).toContain('ui-error-banner');
    expect(screen.getByLabelText(strings.changePassword.confirm).getAttribute('aria-invalid')).toBe('true');
    expect(posted('/api/auth/password')).toHaveLength(0);
  });

  it('SPEC-7/AC-10 PASSWORD_POLICY với hai yêu cầu vi phạm: banner có câu dẫn và đúng hai dòng yêu cầu', async () => {
    passwordResponse = () => json({ code: 'PASSWORD_POLICY', details: { violations: ['too_short', 'missing_special'] } }, 400);
    open(alias);
    fill('Cu#12345', 'Abcdef1', 'Abcdef1');
    await submit();
    const alert = await screen.findByRole('alert');
    expect(alert.className).toContain('ui-error-banner');
    expect(within(alert).getByText(strings.changePassword.errors.policy)).toBeTruthy();
    expect([...alert.querySelectorAll('li')].map((item) => item.textContent)).toEqual([rules.too_short, rules.missing_special]);
  });

  it('SPEC-7/AC-18 chưa đăng nhập mở /change-password: chuyển về /login, không có biểu mẫu đổi mật khẩu', async () => {
    fetchMock.mockImplementation(async (input) => (String(input) === '/config.json' ? json({ supportContactEmail: 'it@example.test' }) : new Response(null, { status: 401 })));
    const router = createMemoryRouter(routes, { initialEntries: ['/change-password'] });
    render(<RouterProvider router={router} />);
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.queryByLabelText(strings.changePassword.current)).toBeNull();
    expect(screen.queryByRole('button', { name: strings.changePassword.submit })).toBeNull();
  });
});
