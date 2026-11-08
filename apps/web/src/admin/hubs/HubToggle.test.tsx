import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { strings } from '../../i18n/vi';
import { routes } from '../../routes';

const admin = {
  address: 'qt@example.test',
  displayName: 'Quản trị',
  role: 'admin',
  mustChangePassword: false,
  resetNotices: [],
} as const;
const text = strings.admin.hubs;

// PLAN-7/TK-20, SPEC-6/R-16: tắt và bật hub từ hàng của danh sách.
const hub = (n: number, overrides: Record<string, unknown> = {}) => ({
  id: `h${n}`,
  address: `hub-${n}@example.test`,
  state: 'enabled',
  retiring: false,
  capacity: 30,
  load_google: 0,
  stored_load: 0,
  unreachable_since: null,
  ...overrides,
});
const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('tắt và bật hub (PLAN-7/TK-20)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let hubs: ReturnType<typeof hub>[] = [];
  let toggle: (action: string, id: string) => Response | Promise<Response> = () => respond(200, {});
  const toggleCalls: string[] = [];

  beforeEach(() => {
    toggleCalls.length = 0;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/admin/hubs') return respond(200, { items: hubs });
      const found = /^\/api\/admin\/hubs\/([^/]+)\/(disable|enable)$/.exec(url.pathname);
      if (found && init?.method === 'POST') {
        toggleCalls.push(`${found[2]} ${found[1]}`);
        return toggle(found[2]!, found[1]!);
      }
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
  const rowOf = async (address: string) => {
    const table = await screen.findByRole('table', { name: text.title });
    return within(table).getByText(address).closest('tr')!;
  };
  const listLoads = () => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname === '/api/admin/hubs').length;

  it('SPEC-6/AC-71 "Tắt hub" hỏi xác nhận nêu địa chỉ; "Hủy" 0 lời gọi; xác nhận 1 lời gọi, tải lại thành "Đã tắt" với "Bật hub"; "Bật hub" không hỏi', async () => {
    hubs = [hub(1), hub(2)];
    toggle = (action, id) => {
      hubs = hubs.map((item) => (item.id === id ? { ...item, state: action === 'disable' ? 'disabled' : 'enabled' } : item));
      return respond(200, {
        state: action === 'disable' ? 'disabled' : 'enabled',
      });
    };
    open();
    fireEvent.click(
      within(await rowOf('hub-2@example.test')).getByRole('button', {
        name: 'Tắt hub',
      }),
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('hub-2@example.test');
    expect(dialog.textContent).toContain('Tắt hub hub-2@example.test? Hub sẽ không nhận alias mới. Bật lại cần app vẫn mạo danh được hộp thư này.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toggleCalls).toEqual([]);

    const loadsBefore = listLoads();
    fireEvent.click(
      within(await rowOf('hub-2@example.test')).getByRole('button', {
        name: 'Tắt hub',
      }),
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Tắt hub',
      }),
    );
    await waitFor(() => expect(within(screen.getByRole('table')).getAllByText('Đã tắt')).toHaveLength(1));
    expect(toggleCalls).toEqual(['disable h2']);
    expect(listLoads()).toBe(loadsBefore + 1);
    const row = await rowOf('hub-2@example.test');
    expect(within(row).getByText('Đã tắt')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(within(row).getByRole('button', { name: 'Bật hub' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(toggleCalls).toEqual(['disable h2', 'enable h2']));
  });

  it('SPEC-6/AC-72 HUB_HAS_ACCOUNTS: dòng lỗi dưới hàng hub-1, hub-1 vẫn "Đang bật"; nút của hàng khóa khi chờ', async () => {
    hubs = [hub(1, { load_google: 10 }), hub(2)];
    let release: (response: Response) => void = () => {};
    toggle = () => new Promise<Response>((resolve) => (release = resolve));
    open();
    const button = within(await rowOf('hub-1@example.test')).getByRole('button', { name: 'Tắt hub' }) as HTMLButtonElement;
    fireEvent.click(button);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Tắt hub',
      }),
    );
    await waitFor(() => expect(button.disabled).toBe(true));
    expect(
      (
        within(await rowOf('hub-2@example.test')).getByRole('button', {
          name: 'Tắt hub',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    await act(async () => release(respond(409, { code: 'HUB_HAS_ACCOUNTS' })));
    const row = await rowOf('hub-1@example.test');
    const error = await screen.findByText('Không tắt được: hub còn alias. Muốn ngừng hub thì retire.');
    expect(error.closest('tr')!.previousElementSibling).toBe(row);
    expect(error.className).toContain('hub-row-error');
    expect(within(row).getByText('Đang bật')).toBeTruthy();
    expect(button.disabled).toBe(false);
  });

  it('SPEC-6/AC-73 bật: HUB_IMPERSONATION_FAILED hiện nguyên văn giải thích, hub-2 vẫn "Đã tắt"; lần sau 409 HUB_ALREADY_ENABLED hiện "Hub này đã được bật."', async () => {
    hubs = [hub(1), hub(2, { state: 'disabled' })];
    const answers = [
      respond(422, {
        code: 'HUB_IMPERSONATION_FAILED',
        details: {
          explanation: 'Delegation chưa ủy quyền scope gmail.modify.',
        },
      }),
      respond(409, { code: 'HUB_ALREADY_ENABLED' }),
    ];
    toggle = () => answers.shift()!;
    open();
    fireEvent.click(
      within(await rowOf('hub-2@example.test')).getByRole('button', {
        name: 'Bật hub',
      }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Delegation chưa ủy quyền scope gmail.modify.')).toBeTruthy();
    expect(within(await rowOf('hub-2@example.test')).getByText('Đã tắt')).toBeTruthy();
    fireEvent.click(
      within(await rowOf('hub-2@example.test')).getByRole('button', {
        name: 'Bật hub',
      }),
    );
    expect(await screen.findByText('Hub này đã được bật.')).toBeTruthy();
    expect(screen.queryByText('Delegation chưa ủy quyền scope gmail.modify.')).toBeNull();
  });
});
