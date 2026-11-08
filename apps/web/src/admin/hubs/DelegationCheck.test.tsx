import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { routes } from '../../routes';

const admin = {
  address: 'qt@example.test',
  displayName: 'Quản trị',
  role: 'admin',
  mustChangePassword: false,
  resetNotices: [],
} as const;

// PLAN-7/TK-22, SPEC-6/R-18: nút "Kiểm delegation" ở trang Hub và bảng kết quả.
const hub = {
  id: 'h1',
  address: 'hub-1@example.test',
  state: 'enabled',
  retiring: false,
  capacity: 30,
  load_google: 0,
  stored_load: 0,
  unreachable_since: null,
};
const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const three = [
  { subject: 'admin@example.test', scope: 'directory', ok: true, explanation: null },
  { subject: 'hub-1@example.test', scope: 'gmail.modify', ok: true, explanation: null },
  { subject: 'hub-1@example.test', scope: 'calendar', ok: false, explanation: 'Thiếu scope calendar.' },
];

describe('kiểm delegation (PLAN-7/TK-22)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let listStatus = 200;
  let answers: (() => Promise<Response> | Response)[] = [];

  beforeEach(() => {
    listStatus = 200;
    answers = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/admin/hubs') return listStatus === 200 ? respond(200, { items: [hub] }) : respond(listStatus, { code: 'INTERNAL' });
      if (url.pathname === '/api/admin/hubs/selectable') return respond(200, { items: [], default_hub_id: null });
      if (url.pathname === '/api/admin/health/delegation' && init?.method === 'POST') return answers.shift()!();
      return respond(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(admin);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const open = () => render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/admin/hubs'] })} />);
  const checkButton = () => screen.findByRole('button', { name: 'Kiểm delegation' });
  const rows = (table: HTMLElement) => within(table).getAllByRole('row').slice(1);

  it('SPEC-6/AC-77 nút khóa và skeleton khi chờ; rồi "2/3 đạt" và bảng ba dòng theo thứ tự, dòng 3 "Lỗi" màu #b91c1c và "Thiếu scope calendar."', async () => {
    let release: () => void = () => {};
    answers = [() => new Promise<Response>((resolve) => (release = () => resolve(respond(200, { results: three }))))];
    open();
    const button = await checkButton();
    fireEvent.click(button);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
    const region = screen.getByRole('region', { name: 'Kiểm delegation' });
    expect(region.querySelectorAll('[data-skeleton-row]').length).toBeGreaterThan(0);
    release();
    expect(await within(region).findByText('2/3 đạt')).toBeTruthy();
    expect((button as HTMLButtonElement).disabled).toBe(false);
    const table = within(region).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Đối tượng', 'Scope', 'Kết quả', 'Giải thích']);
    const body = rows(table);
    expect(body.map((row) => within(row).getAllByRole('cell')[1]!.textContent)).toEqual(['directory', 'gmail.modify', 'calendar']);
    expect(body[0]!.textContent).toContain('admin@example.test');
    const failed = within(body[2]!).getByText('Lỗi');
    expect(failed.style.color).toBe('var(--danger)');
    expect(body[2]!.textContent).toContain('Thiếu scope calendar.');
    expect(body[0]!.textContent).toContain('Đạt');
  });

  it('SPEC-6/AC-78 500 thì banner "Không kiểm được delegation. Hãy thử lại." có "Thử lại"; Thử lại ra bảng; bấm lại thì skeleton rồi kết quả mới', async () => {
    let release: () => void = () => {};
    answers = [
      () => respond(500, { code: 'INTERNAL' }),
      () => respond(200, { results: [three[0]] }),
      () => new Promise<Response>((resolve) => (release = () => resolve(respond(200, { results: three })))),
    ];
    open();
    fireEvent.click(await checkButton());
    const region = screen.getByRole('region', { name: 'Kiểm delegation' });
    const banner = await within(region).findByRole('alert');
    expect(banner.textContent).toContain('Không kiểm được delegation. Hãy thử lại.');
    fireEvent.click(within(banner).getByRole('button', { name: 'Thử lại' }));
    expect(await within(region).findByText('1/1 đạt')).toBeTruthy();
    expect(within(region).queryByRole('alert')).toBeNull();
    fireEvent.click(await checkButton());
    await waitFor(() => expect(region.querySelectorAll('[data-skeleton-row]').length).toBeGreaterThan(0));
    release();
    expect(await within(region).findByText('2/3 đạt')).toBeTruthy();
    expect(rows(within(region).getByRole('table'))).toHaveLength(3);
  });

  it('SPEC-6/AC-119 danh sách hub lỗi: có banner lỗi tải và nút "Kiểm delegation"; bấm thì kết quả hiện dưới banner', async () => {
    listStatus = 500;
    answers = [() => respond(200, { results: three })];
    open();
    const loadBanner = await screen.findByText('Không tải được danh sách hub.');
    fireEvent.click(await checkButton());
    const region = screen.getByRole('region', { name: 'Kiểm delegation' });
    expect(await within(region).findByText('2/3 đạt')).toBeTruthy();
    expect(loadBanner.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('SPEC-6/AC-120 dòng 2 Lỗi không giải thích thì ô Giải thích "—"; 0 kết quả thì không bảng và "Không có kết quả kiểm nào."', async () => {
    answers = [
      () => respond(200, { results: [three[0], { subject: 'hub-1@example.test', scope: 'calendar', ok: false, explanation: null }] }),
      () => respond(200, { results: [] }),
    ];
    open();
    fireEvent.click(await checkButton());
    const region = screen.getByRole('region', { name: 'Kiểm delegation' });
    const table = await within(region).findByRole('table');
    expect(within(rows(table)[1]!).getAllByRole('cell')[3]!.textContent).toBe('—');
    fireEvent.click(await checkButton());
    expect(await within(region).findByText('Không có kết quả kiểm nào.')).toBeTruthy();
    expect(within(region).queryByRole('table')).toBeNull();
  });

  it('SPEC-6/R-18 không có nút "Kiểm delegation" khi danh sách đang tải', async () => {
    open();
    expect(screen.queryByRole('button', { name: 'Kiểm delegation' })).toBeNull();
    await checkButton();
  });
});
