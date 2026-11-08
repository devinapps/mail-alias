import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

// PLAN-7/TK-21, SPEC-6/R-17, R-09: popup sửa sức chứa và dòng "Không nhận alias mới".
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

describe('sửa sức chứa hub (PLAN-7/TK-21)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let hubs: ReturnType<typeof hub>[] = [];
  // Hub có trong ô chọn hub của form tạo alias (DSN-1/API-39).
  let selectable: string[] = [];
  let save: (id: string, body: { capacity: unknown }) => Response = () => respond(200, {});
  const saveCalls: { id: string; body: unknown }[] = [];

  beforeEach(() => {
    saveCalls.length = 0;
    selectable = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/admin/hubs') return respond(200, { items: hubs });
      if (url.pathname === '/api/admin/hubs/selectable')
        return respond(200, {
          items: hubs.filter((item) => selectable.includes(item.id)).map((item) => ({ id: item.id, address: item.address, load: item.load_google, capacity: item.capacity })),
          default_hub_id: null,
        });
      const found = /^\/api\/admin\/hubs\/([^/]+)\/capacity$/.exec(url.pathname);
      if (found && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { capacity: unknown };
        saveCalls.push({ id: found[1]!, body });
        return save(found[1]!, body);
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
  const openDialog = async (address: string) => {
    fireEvent.click(within(await rowOf(address)).getByRole('button', { name: 'Sửa sức chứa' }));
    return screen.getByRole('dialog');
  };
  const listLoads = () => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname === '/api/admin/hubs').length;

  it('SPEC-6/AC-74 popup nêu hub-1, ô điền 30, "Từ 1 đến 30."; "Lưu" khóa với 0, 31, 2.5, rỗng, "1e1", "+5", " 5", "-0", 30; mở với "05", 1, 29', async () => {
    hubs = [hub(1)];
    selectable = ['h1'];
    open();
    const dialog = await openDialog('hub-1@example.test');
    expect(dialog.textContent).toContain('hub-1@example.test');
    expect(dialog.textContent).toContain('Từ 1 đến 30.');
    const input = within(dialog).getByLabelText('Sức chứa') as HTMLInputElement;
    expect(input.value).toBe('30');
    const saveButton = within(dialog).getByRole('button', { name: 'Lưu' }) as HTMLButtonElement;
    for (const value of ['0', '31', '2.5', '', '1e1', '+5', ' 5', '-0', '30']) {
      fireEvent.change(input, { target: { value } });
      expect(input.value, value).toBe(value);
      expect(saveButton.disabled, value).toBe(true);
    }
    for (const value of ['05', '1', '29']) {
      fireEvent.change(input, { target: { value } });
      expect(saveButton.disabled, value).toBe(false);
    }
    expect(within(dialog).getByRole('button', { name: 'Hủy' })).toBeTruthy();
  });

  it('SPEC-6/AC-75 nhập 5, "Lưu": 1 lời gọi capacity 5, popup đóng, tải lại, hàng hub-1 "10/5" kèm "Không nhận alias mới"', async () => {
    hubs = [hub(1, { load_google: 10 })];
    selectable = ['h1'];
    save = (id, body) => {
      hubs = hubs.map((item) => (item.id === id ? { ...item, capacity: body.capacity as number } : item));
      selectable = [];
      return respond(200, { capacity: body.capacity, accepting_new: false });
    };
    open();
    const row = await rowOf('hub-1@example.test');
    expect(within(row).getByText('10/30')).toBeTruthy();
    expect(within(row).queryByText('Không nhận alias mới')).toBeNull();
    const dialog = await openDialog('hub-1@example.test');
    fireEvent.change(within(dialog).getByLabelText('Sức chứa'), { target: { value: '5' } });
    const loadsBefore = listLoads();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saveCalls).toEqual([{ id: 'h1', body: { capacity: 5 } }]);
    await waitFor(() => expect(within(screen.getByRole('table')).queryByText('10/5')).toBeTruthy());
    expect(listLoads()).toBe(loadsBefore + 1);
    expect(within(await rowOf('hub-1@example.test')).getByText('Không nhận alias mới')).toBeTruthy();
  });

  it('SPEC-6/AC-76 INVALID_CAPACITY: popup vẫn mở, "Sức chứa phải là số nguyên từ 1 đến 30.", ô vẫn 12', async () => {
    hubs = [hub(1)];
    selectable = ['h1'];
    save = () => respond(400, { code: 'INVALID_CAPACITY' });
    open();
    const dialog = await openDialog('hub-1@example.test');
    const input = within(dialog).getByLabelText('Sức chứa') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    const error = await within(dialog).findByText('Sức chứa phải là số nguyên từ 1 đến 30.');
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.style.color).toBe('var(--danger)');
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(input.value).toBe('12');
    expect(saveCalls).toHaveLength(1);
  });

  it('SPEC-6/AC-118 hub-1 (29+1 giữ/30) và hub-4 (retiring) có "Không nhận alias mới"; hub-5 (28+1 giữ/30) không', async () => {
    hubs = [hub(1, { load_google: 29 }), hub(4, { retiring: true, load_google: 3 }), hub(5, { load_google: 28 }), hub(6, { state: 'disabled' })];
    // Ô chọn hub (API-39) đã trừ chỗ giữ: hub-1 đầy (29 + 1 ≥ 30), hub-4 retiring, hub-5 còn chỗ (28 + 1 < 30).
    selectable = ['h5'];
    open();
    expect(within(await rowOf('hub-1@example.test')).getByText('Không nhận alias mới')).toBeTruthy();
    expect(within(await rowOf('hub-4@example.test')).getByText('Không nhận alias mới')).toBeTruthy();
    expect(within(await rowOf('hub-5@example.test')).queryByText('Không nhận alias mới')).toBeNull();
    expect(within(await rowOf('hub-6@example.test')).queryByText('Không nhận alias mới')).toBeNull();
  });
});
