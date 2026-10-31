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
    expect(screen.getByRole('button', { name: strings.logout.button })).toBeTruthy();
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
});
