import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadRuntimeConfig, resetRuntimeConfig } from '../config/runtime-config';
import { strings } from '../i18n/vi';
import { routes } from '../routes';
import { sessionStore } from './session-store';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('trang đăng nhập', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let supportEmail = 'it@example.test';
  let loginResponse: () => Response = () => json({}, 500);

  beforeEach(() => {
    supportEmail = 'it@example.test';
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      if (String(input) === '/config.json') return json({ apiUrl: 'https://app.example.test', supportContactEmail: supportEmail });
      if (String(input) === '/api/auth/login') return loginResponse();
      // SPEC-6/R-12: khu admin mở trang Tài khoản, trang này đọc danh sách tài khoản.
      if (String(input).startsWith('/api/admin/accounts')) return json({ items: [], total: 0 });
      return new Response(null, { status: 401 });
    });
    vi.stubGlobal('fetch', fetchMock);
    resetRuntimeConfig();
    sessionStore.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/login'] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const submit = async (address: string, password: string) => {
    fireEvent.change(await screen.findByLabelText(strings.login.address), { target: { value: address } });
    fireEvent.change(screen.getByLabelText(strings.login.password), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: strings.login.submit }));
  };
  const loginBody = () => {
    const call = fetchMock.mock.calls.find(([input]) => String(input) === '/api/auth/login');
    return { init: call?.[1], body: JSON.parse(String(call?.[1]?.body)) as { address: string; password: string } };
  };

  it('SPEC-1/AC-01 alias đăng nhập với địa chỉ có khoảng trắng và chữ hoa: vào /inbox và trang hiện tên hiển thị', async () => {
    loginResponse = () => json({ role: 'alias', displayName: 'First Last', mustChangePassword: false, resetNotices: [] });
    const router = open();

    await submit(' First.Last@example.test ', 'Aa1!aaaa');

    await screen.findByRole('heading', { name: strings.inbox.title });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(screen.getByText('First Last')).toBeTruthy();
    const { init, body } = loginBody();
    expect(init?.method).toBe('POST');
    expect(body).toEqual({ address: ' First.Last@example.test ', password: 'Aa1!aaaa' });
    expect(sessionStore.get()).toMatchObject({ kind: 'active', session: { address: 'first.last@example.test' } });
  });

  it('SPEC-1/AC-02 admin đăng nhập đúng mật khẩu: vào khu admin, không vào Inbox', async () => {
    loginResponse = () => json({ role: 'admin', displayName: 'Quan Tri', mustChangePassword: false, resetNotices: [] });
    const router = open();

    await submit('admin@example.test', 'Aa1!aaaa');

    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    expect(router.state.location.pathname).toBe('/admin/accounts');
    expect(screen.queryByRole('heading', { name: strings.inbox.title })).toBeNull();
  });

  it('SPEC-1/R-14 tài khoản phải đổi mật khẩu được đưa tới màn hình đổi mật khẩu thay vì Inbox', async () => {
    loginResponse = () => json({ role: 'alias', displayName: 'First Last', mustChangePassword: true, resetNotices: [] });
    const router = open();

    await submit('first.last@example.test', 'Aa1!aaaa');

    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(router.state.location.pathname).toBe('/change-password');
  });

  it.each([
    ['401 thất bại chung', 401, { code: 'INVALID_CREDENTIALS' }, strings.login.errors.invalidCredentials],
    ['429 bị khóa tạm', 429, { code: 'TOO_MANY_ATTEMPTS', details: { lockMinutes: 15 } }, 'Quá nhiều lần thử, thử lại sau 15 phút'],
    ['403 alias không có hub', 403, { code: 'ACCOUNT_NOT_SET_UP' }, strings.login.errors.notSetUp],
    ['503 hub không truy cập được', 503, { code: 'MAILBOX_UNAVAILABLE', referenceId: 'ABC123' }, 'Hộp thư tạm thời không truy cập được, đội vận hành đã được báo. Mã tham chiếu: ABC123'],
    ['500 lỗi khác', 500, { code: 'INTERNAL_ERROR', referenceId: 'XYZ789' }, `${strings.login.errors.unexpected} Mã tham chiếu: XYZ789`],
  ])('DSN-1/API-01 %s: hiện câu tiếng Việt, ở lại trang đăng nhập, không lưu phiên và xóa ô mật khẩu', async (_name, status, body, expected) => {
    loginResponse = () => json(body, status);
    const router = open();

    await submit('first.last@example.test', 'Sai1!sai');

    expect((await screen.findByRole('alert')).textContent).toBe(expected);
    expect(router.state.location.pathname).toBe('/login');
    expect(sessionStore.get()).not.toMatchObject({ kind: 'active' });
    expect((screen.getByLabelText(strings.login.password) as HTMLInputElement).value).toBe('');
  });

  it('SPEC-1/AC-46 bị khóa tạm thì câu hiển thị nêu đúng số phút của khóa (lockMinutes của máy chủ), không phải số cố định', async () => {
    loginResponse = () => json({ code: 'TOO_MANY_ATTEMPTS', details: { lockMinutes: 30 } }, 429);
    open();
    await submit('first.last@example.test', 'Aa1!aaaa');
    expect((await screen.findByRole('alert')).textContent).toBe('Quá nhiều lần thử, thử lại sau 30 phút');
  });

  it('mất kết nối khi đăng nhập: hiện câu lỗi chung và cho thử lại', async () => {
    loginResponse = () => {
      throw new TypeError('Failed to fetch');
    };
    open();
    await submit('first.last@example.test', 'Aa1!aaaa');
    expect((await screen.findByRole('alert')).textContent).toBe(strings.login.errors.unexpected);
    expect((screen.getByRole('button', { name: strings.login.submit }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('SPEC-1/AC-25 trang hiện gợi ý "quên mật khẩu, liên hệ admin" với mailto lấy từ config.json; đổi config rồi mở lại thì link đổi theo', async () => {
    open();
    let link = await screen.findByRole('link', { name: strings.login.forgot.link });
    expect(link.getAttribute('href')).toBe('mailto:it@example.test');
    expect(document.body.textContent).toContain(strings.login.forgot.text);
    cleanup();

    supportEmail = 'help@example.test';
    resetRuntimeConfig();
    open();
    link = await screen.findByRole('link', { name: strings.login.forgot.link });
    expect(link.getAttribute('href')).toBe('mailto:help@example.test');
  });

  it('SPEC-1/AC-25 không có config.json dùng được: vẫn hiện câu gợi ý nhưng không có link, và trang không có ô hay đường đặt lại qua email', async () => {
    fetchMock.mockImplementation(async (input) => (String(input) === '/config.json' ? new Response('<html>', { status: 200 }) : new Response(null, { status: 401 })));
    open();
    await screen.findByLabelText(strings.login.address);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/config.json', expect.anything()));
    await loadRuntimeConfig(); // cùng lời hứa của trang: đã xử lý xong config.json trước khi kiểm
    await act(async () => undefined);
    expect(screen.queryByRole('link')).toBeNull();
    expect(document.body.textContent).toContain(strings.login.forgot.text);
    expect(document.querySelectorAll('input[type="email"], input[type="text"]')).toHaveLength(1); // chỉ ô địa chỉ đăng nhập
    expect(screen.queryByText(/đặt lại mật khẩu/i)).toBeNull();
  });
  // PLAN-8/TK-01, SPEC-7/R-01, R-02: bố cục thẻ, banner lỗi, thông báo thành công và nút khóa khi gửi.
  it('SPEC-7/AC-01 thẻ đăng nhập: tiêu đề, hai ô, nút chính và dòng quên mật khẩu nằm trong thẻ biểu mẫu; không có thanh phiên', async () => {
    open();
    await screen.findByLabelText(strings.login.address);
    const page = document.querySelector('main.auth-page')!;
    expect(page).not.toBeNull();
    const card = page.querySelector('.auth-card')!;
    expect(card.querySelector('h1')!.textContent).toBe(strings.login.title);
    expect(card.querySelectorAll('input')).toHaveLength(2);
    const submitButton = card.querySelector('button[type="submit"]')!;
    expect(submitButton.getAttribute('data-variant')).toBe('primary');
    expect(submitButton.className).toContain('auth-submit');
    expect(card.textContent).toContain(strings.login.forgot.text);
    expect(document.querySelector('header.session-bar')).toBeNull();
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

  it('SPEC-7/AC-21 chế độ Tối: nền trang #191614, thẻ #232019 viền #3b352d, nút chính #b9795a chữ #1c120d, banner lỗi nền #38221f chữ #e3aaa1, tất cả qua token, không CSS tối riêng', () => {
    const dark = darkValues();
    expect([dark.page, dark.surface, dark.border, dark.primary, dark['on-primary'], dark['danger-soft'], dark['danger-soft-text']]).toEqual(['#191614', '#232019', '#3b352d', '#b9795a', '#1c120d', '#38221f', '#e3aaa1']);
    const form = readFileSync(join(__dirname, 'auth-form.css'), 'utf8');
    const ui = readFileSync(join(__dirname, '..', 'ui', 'ui.css'), 'utf8');
    expect(form).toMatch(/\.auth-page\s*\{[^}]*background:\s*var\(--page\)/);
    expect(form).toMatch(/\.auth-card\s*\{[^}]*border:\s*1px solid var\(--border\)[^}]*background:\s*var\(--surface\)/);
    expect(ui).toMatch(/\.ui-button\[data-variant='primary'\]\s*\{[^}]*background:\s*var\(--primary\)[^}]*color:\s*var\(--on-primary\)/);
    expect(ui).toMatch(/\.ui-error-banner\s*\{[^}]*background:\s*var\(--danger-soft\)[^}]*color:\s*var\(--danger-soft-text\)/);
    for (const css of [form, ui]) expect(css).not.toMatch(/prefers-color-scheme|data-theme/);
  });

  it('SPEC-7/AC-03 INVALID_CREDENTIALS: banner lỗi dưới các ô, ô mật khẩu trống, ô địa chỉ giữ nguyên', async () => {
    loginResponse = () => json({ code: 'INVALID_CREDENTIALS' }, 401);
    open();
    await submit('an@example.test', 'sai-mat-khau');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(strings.login.errors.invalidCredentials);
    expect(alert.className).toContain('ui-error-banner');
    expect((screen.getByLabelText(strings.login.password) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(strings.login.address) as HTMLInputElement).value).toBe('an@example.test');
  });

  it('SPEC-7/AC-04 đang gửi: nút hiện "Đang đăng nhập…" và bị khóa cho tới khi API trả lời', async () => {
    let release: (response: Response) => void = () => {};
    fetchMock.mockImplementation(async (input) => {
      if (String(input) === '/config.json') return json({ apiUrl: 'https://app.example.test', supportContactEmail: supportEmail });
      if (String(input) === '/api/auth/login') return new Promise<Response>((resolve) => (release = resolve));
      return new Response(null, { status: 401 });
    });
    open();
    await submit('an@example.test', 'Aa1!aaaa');
    const button = (await screen.findByRole('button', { name: strings.login.submitting })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    release(json({ code: 'INVALID_CREDENTIALS' }, 401));
    await screen.findByRole('alert');
    expect((screen.getByRole('button', { name: strings.login.submit }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('SPEC-7/AC-05 sau khi đổi mật khẩu: khối thông báo thành công mang lớp thông báo của giao diện', async () => {
    sessionStore.endAfterPasswordChange();
    open();
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toBe(strings.login.passwordUpdated);
    expect(notice.className).toContain('auth-notice');
  });
});
