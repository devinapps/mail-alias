import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { strings } from '../i18n/vi';
import { routes } from '../routes';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;

const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// PLAN-7/TK-01, SPEC-6/R-01: điều hướng quản trị và thẻ lớn ở trang chủ admin.
describe('khung quản trị (PLAN-7/TK-01)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const open = (path: string) => {
    const router = createMemoryRouter(routes, { initialEntries: [path] });
    const view = render(<RouterProvider router={router} />);
    return { router, ...view };
  };

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/admin/accounts') return respond(200, { items: [], total: 0 });
      if (url.pathname === '/api/admin/audit') return respond(200, []);
      return respond(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-6/AC-01 trang chủ admin có tiêu đề "Quản trị" và ba thẻ lớn "Tài khoản", "Hub" và "Nhật ký audit" theo thứ tự đó, không có thanh điều hướng riêng', async () => {
    sessionStore.set(admin);
    const { container } = open('/admin');
    await screen.findByRole('heading', { name: strings.admin.title });
    const cards = Array.from(container.querySelectorAll('a.admin-card')).map((link) => link.textContent);
    expect(cards).toEqual([strings.admin.accountsLink, strings.admin.hubsLink, strings.admin.auditLink]);
    expect(container.querySelector('nav.admin-nav')).toBeNull();
  });

  it('SPEC-6/AC-03 ở /admin/accounts điều hướng quản trị có "Tài khoản" đang là trang hiện tại, "Hub" và "Nhật ký audit"', async () => {
    sessionStore.set(admin);
    const { container } = open('/admin/accounts');
    await screen.findByRole('heading', { name: strings.admin.accounts.title });
    const nav = container.querySelector('nav.admin-nav')!;
    expect(nav).not.toBeNull();
    expect(Array.from(nav.querySelectorAll('a')).map((link) => link.textContent)).toEqual([strings.admin.accountsLink, strings.admin.hubsLink, strings.admin.auditLink]);
    expect(nav.querySelector('a[aria-current="page"]')!.textContent).toBe(strings.admin.accountsLink);
  });

  it('SPEC-6/AC-03 ở /admin/audit "Nhật ký audit" là trang hiện tại', async () => {
    sessionStore.set(admin);
    const { container } = open('/admin/audit');
    await screen.findByRole('heading', { name: strings.admin.audit.title });
    expect(container.querySelector('nav.admin-nav a[aria-current="page"]')!.textContent).toBe(strings.admin.auditLink);
  });

  it('SPEC-6/AC-40 ở /admin/hubs điều hướng theo thứ tự "Tài khoản", "Hub", "Nhật ký audit"; "Hub" là trang hiện tại và "Tài khoản" thì không', async () => {
    sessionStore.set(admin);
    const { container } = open('/admin/hubs');
    await screen.findByRole('heading', { name: strings.admin.hubs.title });
    const nav = container.querySelector('nav.admin-nav')!;
    expect(Array.from(nav.querySelectorAll('a')).map((link) => link.textContent)).toEqual([strings.admin.accountsLink, strings.admin.hubsLink, strings.admin.auditLink]);
    expect(nav.querySelector('a[aria-current="page"]')!.textContent).toBe(strings.admin.hubsLink);
    expect(Array.from(nav.querySelectorAll('a[aria-current="page"]'))).toHaveLength(1);
  });

  it('SPEC-6/AC-41 phiên alias mở /admin/hubs bị từ chối: chuyển về /inbox, không có điều hướng quản trị và 0 lời gọi API hub', async () => {
    sessionStore.set(alias);
    const { router, container } = open('/admin/hubs');
    await screen.findByRole('heading', { name: strings.inbox.title });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(container.querySelector('nav.admin-nav')).toBeNull();
    expect(fetchMock.mock.calls.filter(([input]) => String(input).startsWith('/api/admin/hubs'))).toHaveLength(0);
  });

  it('SPEC-6/AC-23 phiên alias mở /admin bị từ chối: chuyển về /inbox và không có điều hướng quản trị', async () => {
    sessionStore.set(alias);
    const { router, container } = open('/admin');
    await screen.findByRole('heading', { name: strings.inbox.title });
    expect(router.state.location.pathname).toBe('/inbox');
    expect(container.querySelector('nav.admin-nav')).toBeNull();
    expect(container.querySelector('a.admin-card')).toBeNull();
  });
});
