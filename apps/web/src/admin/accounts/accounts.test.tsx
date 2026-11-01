import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../../i18n/vi';
import { AccountDetail } from './AccountDetail';
import { AdminPage } from '../../routes';
import { AccountsPage } from './AccountsPage';

const text = strings.admin.accounts;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const DUNG = { id: '6f1c2d3e-0000-4000-8000-0000000000d1', address: 'dung.pham@example.test', display_name: 'Dung Pham', hub: { id: 'h1', address: 'hub-a@example.test' }, role: 'alias', state: 'enabled' };
const PENDING = { ...DUNG, id: '6f1c2d3e-0000-4000-8000-0000000000d2', address: 'cho.don@example.test', display_name: 'Cho Don', state: 'cleanup_pending' };
const AN = { id: '6f1c2d3e-0000-4000-8000-0000000000a1', address: 'an.admin@example.test', display_name: 'An Admin', hub: null, role: 'admin', state: 'enabled' };

interface Call {
  url: string;
  init: RequestInit | undefined;
}

describe('màn hình admin tài khoản', () => {
  const calls: Call[] = [];
  let routes: (url: string, init?: RequestInit) => Response;

  beforeEach(() => {
    calls.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        return routes(url, init);
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const writes = () => calls.filter((call) => (call.init?.method ?? 'GET') !== 'GET');
  const rowOf = async (address: string) => within((await screen.findByText(address)).closest('tr') as HTMLElement);

  it('SPEC-2/AC-20 admin bấm Delete trên alias enabled: hộp thoại nêu địa chỉ xuất hiện và chưa có request thay đổi nào', async () => {
    routes = () => json({ items: [DUNG], total: 1 });
    render(<AccountsPage />);

    fireEvent.click((await rowOf(DUNG.address)).getByRole('button', { name: text.actions.delete }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain(DUNG.address);
    expect(writes()).toHaveLength(0);
  });

  it('SPEC-2/AC-24 cleanup pending: mỗi lần bấm Delete đều hiện hộp thoại nêu tên alias, xác nhận gửi header địa chỉ và tài khoản hết khỏi danh sách', async () => {
    let deleted = false;
    routes = (_url, init) => {
      if (init?.method === 'DELETE') {
        deleted = true;
        return json({ deleted: true });
      }
      return json({ items: deleted ? [] : [PENDING], total: deleted ? 0 : 1 });
    };
    render(<AccountsPage />);

    // Lần bấm thứ nhất: đóng hộp thoại, không gọi API.
    fireEvent.click((await rowOf(PENDING.address)).getByRole('button', { name: text.actions.delete }));
    expect((await screen.findByRole('dialog')).textContent).toContain(PENDING.address);
    fireEvent.click(screen.getByRole('button', { name: text.dialog.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toHaveLength(0);

    // Lần bấm thứ hai: hộp thoại nêu lại tên alias, xác nhận mới gọi API.
    fireEvent.click((await rowOf(PENDING.address)).getByRole('button', { name: text.actions.delete }));
    expect((await screen.findByRole('dialog')).textContent).toContain(PENDING.address);
    fireEvent.click(screen.getByRole('button', { name: text.dialog.confirm }));

    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.url).toBe(`/api/admin/accounts/${PENDING.id}`);
    expect(writes()[0]!.init).toMatchObject({ method: 'DELETE', headers: { 'x-confirm-address': PENDING.address } });
    await waitFor(() => expect(screen.queryByText(PENDING.address)).toBeNull());
  });

  it('SPEC-2/AC-24 phần còn sót: trả cleanup_pending thì hộp thoại nêu từng phần còn sót và tài khoản vẫn trong danh sách', async () => {
    routes = (_url, init) =>
      init?.method === 'DELETE'
        ? json({ state: 'cleanup_pending', leftovers: [{ resource: 'send_as', detail: 'hub-a@example.test/cho.don@example.test', last_error: 'x' }] })
        : json({ items: [PENDING], total: 1 });
    render(<AccountsPage />);

    fireEvent.click((await rowOf(PENDING.address)).getByRole('button', { name: text.actions.delete }));
    fireEvent.click(await screen.findByRole('button', { name: text.dialog.confirm }));

    expect((await screen.findByRole('alert')).textContent).toContain(text.dialog.leftover('send_as', 'hub-a@example.test/cho.don@example.test'));
    expect(screen.getByText(PENDING.address)).toBeTruthy();
  });

  it('SPEC-2/AC-38 form tạo alias: ô chọn chỉ có hub-A (29/30) và hub-B (8/30) từ máy chủ, mặc định chọn hub-B', async () => {
    routes = (url) =>
      url === '/api/admin/hubs/selectable'
        ? json({
            items: [
              { id: 'hub-a-id', address: 'hub-a@example.test', load: 29, capacity: 30 },
              { id: 'hub-b-id', address: 'hub-b@example.test', load: 8, capacity: 30 },
            ],
            default_hub_id: 'hub-b-id',
          })
        : json({ items: [], total: 0 });
    render(<AccountsPage />);

    fireEvent.click(await screen.findByRole('button', { name: text.actions.createAlias }));

    const select = (await screen.findByLabelText(text.create.hub)) as HTMLSelectElement;
    await waitFor(() => expect(select.options).toHaveLength(2));
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([text.create.hubOption('hub-a@example.test', 29, 30), text.create.hubOption('hub-b@example.test', 8, 30)]);
    expect(select.value).toBe('hub-b-id');
  });

  it('SPEC-2/AC-38 gửi form: POST đúng thân với hub đã chọn rồi báo trạng thái', async () => {
    routes = (url, init) => {
      if (init?.method === 'POST') return json({ account_id: 'new', state: 'enabled', steps: [] }, 202);
      if (url === '/api/admin/hubs/selectable') return json({ items: [{ id: 'hub-b-id', address: 'hub-b@example.test', load: 8, capacity: 30 }], default_hub_id: 'hub-b-id' });
      return json({ items: [], total: 0 });
    };
    render(<AccountsPage />);
    fireEvent.click(await screen.findByRole('button', { name: text.actions.createAlias }));
    await screen.findByLabelText(text.create.hub);
    fireEvent.change(screen.getByLabelText(text.create.address), { target: { value: 'moi@example.test' } });
    fireEvent.change(screen.getByLabelText(text.create.displayName), { target: { value: 'Moi' } });
    fireEvent.change(screen.getByLabelText(text.create.password), { target: { value: 'Mat-khau-1!' } });
    fireEvent.click(screen.getByRole('button', { name: text.create.submit }));

    expect((await screen.findByRole('status')).textContent).toContain(text.states.enabled);
    expect(JSON.parse(writes()[0]!.init!.body as string)).toEqual({ address: 'moi@example.test', display_name: 'Moi', hub_id: 'hub-b-id', password: 'Mat-khau-1!' });
  });

  it('SPEC-2/AC-38 tắt rồi bật lại login: gọi disable rồi enable và danh sách tải lại', async () => {
    let state = 'enabled';
    routes = (url, init) => {
      if (init?.method === 'POST') {
        state = url.endsWith('/disable') ? 'disabled' : 'enabled';
        return json({ state });
      }
      return json({ items: [{ ...DUNG, state }], total: 1 });
    };
    render(<AccountsPage />);

    fireEvent.click((await rowOf(DUNG.address)).getByRole('button', { name: text.actions.disable }));
    fireEvent.click(await (await rowOf(DUNG.address)).findByRole('button', { name: text.actions.enable }));
    await (await rowOf(DUNG.address)).findByRole('button', { name: text.actions.disable });

    expect(writes().map((call) => call.url)).toEqual([`/api/admin/accounts/${DUNG.id}/disable`, `/api/admin/accounts/${DUNG.id}/enable`]);
  });

  it('SPEC-2/AC-113 màn hình login admin của chính mình và của admin khác không có ô sửa hộp thư liên kết', () => {
    for (const admin of [AN, { ...AN, id: 'other', address: 'binh.admin@example.test' }]) {
      const { unmount } = render(<AccountDetail account={admin as never} />);
      expect(screen.getByText(admin.address)).toBeTruthy();
      expect(screen.queryAllByRole('textbox')).toHaveLength(0);
      expect(screen.queryByLabelText(/hộp thư liên kết/i)).toBeNull();
      expect(document.querySelector('input, textarea, select')).toBeNull();
      unmount();
    }
    expect(calls).toHaveLength(0);
  });

  it('SPEC-2/AC-20 trang quản trị có liên kết tới màn hình tài khoản', () => {
    render(
      <MemoryRouter>
        <AdminPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: strings.admin.accountsLink }).getAttribute('href')).toBe('/admin/accounts');
  });
});
