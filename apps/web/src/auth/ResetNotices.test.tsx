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
const sentence = 'admin@inapps.net đặt lại mật khẩu lúc 23:50 ngày 31/10/2026';
const notice = { adminAddress: 'admin@inapps.net', at: '2026-10-31T16:50:00.000Z', text: sentence };

// SPEC-5/R-09 (1.0.0): Lịch sử bảo mật, Đổi mật khẩu, Đăng xuất nằm trong menu tài khoản; mở menu trước khi bấm mục.
const openAccountMenu = () => fireEvent.click(document.querySelector('[data-session-part="menu"]') as HTMLElement);

describe('thông báo đặt lại mật khẩu', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let notices: unknown[] = [];

  beforeEach(() => {
    notices = [notice];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      if (String(input) === '/config.json') return json({});
      if (String(input) === '/api/auth/login') return json({ role: 'alias', displayName: 'Nguyen An', mustChangePassword: true, resetNotices: notices });
      if (String(input) === '/api/auth/logout') return new Response(null, { status: 204 });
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

  const signIn = async () => {
    fireEvent.change(screen.getByLabelText(strings.login.address), { target: { value: 'an@example.test' } });
    fireEvent.change(screen.getByLabelText(strings.login.password), { target: { value: 'Tam#12345' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: strings.login.submit }));
    });
  };

  it('SPEC-1/AC-30 alias đăng nhập bằng mật khẩu tạm thấy câu nêu admin và giờ đặt lại', async () => {
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/login'] })} />);
    await signIn();

    const region = await screen.findByRole('region', { name: strings.resetNotices.label });
    expect(within(region).getByText(sentence)).toBeTruthy();
  });

  it('SPEC-1/AC-97 giao diện không có thao tác đóng thông báo; đăng xuất rồi đăng nhập lại vẫn hiện thông báo cũ', async () => {
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/login'] })} />);
    await signIn();
    const region = await screen.findByRole('region', { name: strings.resetNotices.label });
    expect(within(region).queryAllByRole('button')).toHaveLength(0);
    expect(within(region).queryAllByRole('link')).toHaveLength(0);

    openAccountMenu();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: strings.logout.button }));
    });
    await waitFor(() => expect(screen.getByRole('heading', { name: strings.login.title })).toBeTruthy());
    expect(screen.queryByRole('region', { name: strings.resetNotices.label })).toBeNull();

    await signIn();
    expect(within(await screen.findByRole('region', { name: strings.resetNotices.label })).getByText(sentence)).toBeTruthy();
  });

  it('SPEC-1/R-15 hai lần đặt lại cùng một thời điểm đều hiện đủ, không dòng nào rơi mất', async () => {
    notices = [notice, { ...notice, adminAddress: 'b@inapps.net', text: 'b@inapps.net đặt lại mật khẩu lúc 23:50 ngày 31/10/2026' }];
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/login'] })} />);
    await signIn();
    const region = await screen.findByRole('region', { name: strings.resetNotices.label });
    expect(within(region).getAllByRole('listitem')).toHaveLength(2);
  });

  it('SPEC-1/R-15 nhiều lần đặt lại trong 30 ngày hiện đủ, theo thứ tự máy chủ trả; không có thông báo thì không hiện vùng nào', async () => {
    notices = [{ ...notice, text: 'a đặt lại mật khẩu lúc 09:00 ngày 01/10/2026' }, notice];
    const view = render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/login'] })} />);
    await signIn();
    const region = await screen.findByRole('region', { name: strings.resetNotices.label });
    expect(within(region).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['a đặt lại mật khẩu lúc 09:00 ngày 01/10/2026', sentence]);

    view.unmount();
    sessionStore.clear();
    notices = [];
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/login'] })} />);
    await signIn();
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(screen.queryByRole('region', { name: strings.resetNotices.label })).toBeNull();
  });

  // PLAN-8/TK-06, SPEC-7/R-05 0.3.0: mọi lần đặt lại đã được báo 1 lần thì phiên không mang thông báo và không có khối.
  it('SPEC-7/AC-19 phiên không có thông báo đặt lại (đã báo 1 lần): mở trang thì không có khối thông báo dưới thanh phiên', async () => {
    notices = [];
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/login'] })} />);
    await signIn();
    await screen.findByRole('heading', { name: strings.changePassword.title });
    expect(screen.queryByRole('region', { name: strings.resetNotices.label })).toBeNull();
    expect(document.querySelector('.reset-notices')).toBeNull();
  });

  // PLAN-8/TK-04, SPEC-7/R-05: khối nằm ngay dưới thanh phiên, mỗi lần đặt lại một dòng, không có nút đóng.
  it('SPEC-7/AC-17 phiên có 2 thông báo: khối mang lớp thông báo, nằm ngay dưới thanh phiên, đúng 2 dòng, không có nút đóng', async () => {
    notices = [notice, { ...notice, adminAddress: 'b@inapps.net', text: 'b@inapps.net đặt lại mật khẩu lúc 09:00 ngày 01/11/2026' }];
    sessionStore.set({ address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: notices as never });
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/inbox'] })} />);
    const region = await screen.findByRole('region', { name: strings.resetNotices.label });
    expect(region.className).toContain('reset-notices');
    expect(document.querySelector('header.session-bar')!.nextElementSibling).toBe(region);
    expect(within(region).getAllByRole('listitem')).toHaveLength(2);
    expect(within(region).queryAllByRole('button')).toHaveLength(0);
    // SPEC-7/R-05 (design system 1.4): nền #f6efe7 viền #eadfd3 qua token; jsdom không nạp CSS nên kiểm luật CSS.
    const tokens = readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
    expect(tokens).toMatch(/:root\s*\{[^}]*--surface-muted:\s*#f6efe7/);
    expect(tokens).toMatch(/:root\s*\{[^}]*--border:\s*#eadfd3/);
    const css = readFileSync(join(__dirname, 'reset-notices.css'), 'utf8');
    expect(css).toMatch(/\.reset-notices\s*\{[^}]*border:\s*1px solid var\(--border\)/);
    expect(css).toMatch(/\.reset-notices\s*\{[^}]*background:\s*var\(--surface-muted\)/);
  });
});
