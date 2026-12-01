import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../../i18n/vi';
import { AccountDetail } from './AccountDetail';
import { AdminMenu } from '../AdminLayout';
import { AccountsPage } from './AccountsPage';
import { sessionStore } from '../../auth/session-store';

// PLAN-7/TK-38, SPEC-6/R-03, R-09 (ASM-33, SRC-151#L33): giá trị cuối cùng do e2e đo bằng màu tính ra; ở đây khóa nguồn CSS: huy hiệu dùng token trung tính, không --accent, không màu xanh.
const cssRules = (css: string, selector: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').some((s) => s.trim() === selector)).map((m) => m[2]!).join('\n');
const accountsCss = readFileSync(join(__dirname, 'accounts.css'), 'utf8');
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
    await waitFor(() => expect(select.options).toHaveLength(3));
    // Báo cáo kiểm thử UI1: dòng đầu là gợi ý "Chọn hub…" (không chọn được), rồi hai hub.
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([text.create.chooseHub, text.create.hubOption('hub-a@example.test', 29, 30), text.create.hubOption('hub-b@example.test', 8, 30)]);
    expect((select.options[0] as HTMLOptionElement).disabled).toBe(true);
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

    // SPEC-6/R-04 (1.1.0): tạo xong thì popup đóng, không có thông báo thêm.
    await waitFor(() => expect(screen.queryByRole('form', { name: text.create.title })).toBeNull());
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
        <AdminMenu />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: strings.admin.accountsLink }).getAttribute('href')).toBe('/admin/accounts');
  });
  // PLAN-7/TK-02, SPEC-6/R-02, R-03, R-08: bốn trạng thái, huy hiệu, phân trang của danh sách tài khoản.
  const person = (index: number, extra: Partial<Omit<typeof DUNG, 'hub'>> & { hub?: typeof DUNG.hub | null } = {}) => ({ ...DUNG, id: `p${index}`, address: `nguoi${index}@example.test`, display_name: `Người ${index}`, ...extra });
  const skeletonRows = (container: HTMLElement) => container.querySelectorAll('[data-skeleton-row]').length;

  it('SPEC-6/AC-04 đang tải hiện đúng 5 dòng skeleton, rồi 3 tài khoản và skeleton biến mất', async () => {
    let release: (response: Response) => void = () => {};
    routes = () => {
      throw new Error('không dùng');
    };
    (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => new Promise<Response>((resolve) => (release = resolve)));
    const { container } = render(<AccountsPage />);
    await waitFor(() => expect(skeletonRows(container)).toBe(5));
    release(json({ items: [person(1), person(2), person(3)], total: 3 }));
    await screen.findByText('nguoi1@example.test');
    expect(skeletonRows(container)).toBe(0);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
  });

  it('SPEC-6/AC-05 0 tài khoản: hiện "Không có tài khoản nào.", không có bảng và không có nút trong vùng danh sách', async () => {
    routes = () => json({ items: [], total: 0 });
    const { container } = render(<AccountsPage />);
    await screen.findByText(text.empty);
    expect(container.querySelector('table')).toBeNull();
    expect(container.querySelectorAll('.accounts-list button')).toHaveLength(0);
  });

  it('SPEC-6/AC-06 lỗi lần tải đầu: banner lỗi có nút Thử lại và không có bảng', async () => {
    routes = () => json({}, 500);
    const { container } = render(<AccountsPage />);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(text.failed);
    expect(within(alert).getByRole('button', { name: text.retry })).toBeTruthy();
    expect(container.querySelector('table')).toBeNull();
    expect(alert.className).toContain('ui-error-banner');
  });

  it('SPEC-6/AC-07 bấm Thử lại khi API hồi phục: 5 dòng skeleton rồi 3 tài khoản, banner biến mất', async () => {
    let calls = 0;
    let release: (response: Response) => void = () => {};
    (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => (++calls === 1 ? Promise.resolve(json({}, 500)) : new Promise<Response>((resolve) => (release = resolve))));
    const { container } = render(<AccountsPage />);
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: text.retry }));
    await waitFor(() => expect(skeletonRows(container)).toBe(5));
    release(json({ items: [person(1), person(2), person(3)], total: 3 }));
    await screen.findByText('nguoi1@example.test');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-6/AC-08 huy hiệu trạng thái: Đang bật, Đang chờ dọn và Đã tắt có data-state và lớp huy hiệu riêng; bảng có sáu cột đúng thứ tự', async () => {
    routes = () => json({ items: [person(1), person(2, { state: 'cleanup_pending' }), person(3, { state: 'disabled' })], total: 3 });
    const { container } = render(<AccountsPage />);
    await screen.findByText('nguoi1@example.test');
    expect(Array.from(container.querySelectorAll('thead th')).map((th) => th.textContent)).toEqual(Object.values(text.columns));
    const badges = Array.from(container.querySelectorAll('.account-state')).map((badge) => [badge.getAttribute('data-state'), badge.textContent]);
    expect(badges).toEqual([
      ['enabled', text.states.enabled],
      ['cleanup_pending', text.states.cleanup_pending],
      ['disabled', text.states.disabled],
    ]);
  });

  it('SPEC-6/AC-09 mỗi ô của hàng mang data-label để CSS dựng thẻ ở 375; địa chỉ 80 ký tự nằm trong ô cho phép xuống dòng', async () => {
    const longAddress = `${'d'.repeat(70)}@example.test`;
    routes = () => json({ items: [person(1, { address: longAddress })], total: 1 });
    const { container } = render(<AccountsPage />);
    await screen.findByText(longAddress);
    const labels = Array.from(container.querySelectorAll('tbody tr:first-child td')).map((cell) => cell.getAttribute('data-label'));
    expect(labels).toEqual(Object.values(text.columns));
    expect(container.querySelector('td.account-address')!.textContent).toBe(longAddress);
  });

  it('SPEC-6/AC-10 51 tài khoản: trang 1 có "Trang 1 (51 tài khoản)", Trang trước khóa, Trang sau bật; bấm Trang sau thì Trang sau khóa', async () => {
    routes = (url) => {
      const page = Number(new URL(url, 'http://web.test').searchParams.get('page'));
      return json(page === 1 ? { items: Array.from({ length: 50 }, (_, i) => person(i)), total: 51 } : { items: [person(50)], total: 51 });
    };
    render(<AccountsPage />);
    await screen.findByText(text.page(1, 51));
    expect((screen.getByRole('button', { name: text.previous }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: text.next }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: text.next }));
    await screen.findByText(text.page(2, 51));
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect((screen.getByRole('button', { name: text.next }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('SPEC-6/AC-11 đúng 50 tài khoản: cả Trang trước và Trang sau đều khóa', async () => {
    routes = () => json({ items: Array.from({ length: 50 }, (_, i) => person(i)), total: 50 });
    render(<AccountsPage />);
    await screen.findByText(text.page(1, 50));
    expect((screen.getByRole('button', { name: text.previous }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: text.next }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('SPEC-6/AC-17 tắt login trả LAST_ADMIN: hiện thông báo admin cuối bằng banner lỗi và trạng thái không đổi', async () => {
    routes = (url, init) => (init?.method === 'POST' ? json({ code: 'LAST_ADMIN' }, 409) : json({ items: [AN], total: 1 }));
    render(<AccountsPage />);
    fireEvent.click((await rowOf(AN.address)).getByRole('button', { name: text.actions.disable }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(text.stateErrors.lastAdmin);
    expect(alert.className).toContain('ui-error-banner');
    expect((await rowOf(AN.address)).getByText(text.states.enabled)).toBeTruthy();
  });

  it('SPEC-6/AC-24 lọc từ trạng thái rỗng rồi từ trạng thái lỗi: mỗi lần hiện 5 dòng skeleton rồi kết quả mới, banner cũ biến mất', async () => {
    let step = 0;
    let release: (response: Response) => void = () => {};
    (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => {
      step += 1;
      if (step === 1) return Promise.resolve(json({ items: [], total: 0 }));
      if (step === 2 || step === 3) return new Promise<Response>((resolve) => (release = resolve));
      return Promise.resolve(json({}, 500));
    });
    const { container } = render(<AccountsPage />);
    await screen.findByText(text.empty);
    fireEvent.change(screen.getByLabelText(text.filter), { target: { value: 'lan' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));
    await waitFor(() => expect(skeletonRows(container)).toBe(5));
    release(json({}, 500));
    await screen.findByRole('alert');
    fireEvent.change(screen.getByLabelText(text.filter), { target: { value: 'minh' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));
    await waitFor(() => expect(skeletonRows(container)).toBe(5));
    expect(screen.queryByRole('alert')).toBeNull();
    release(json({ items: [person(1)], total: 1 }));
    await screen.findByText('nguoi1@example.test');
  });
  it('SPEC-6/AC-24 lọc lại đúng giá trị "lan" từ trạng thái lỗi vẫn tải lại: hiện 5 dòng skeleton rồi kết quả, banner biến mất', async () => {
    let step = 0;
    let release: (response: Response) => void = () => {};
    (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => {
      step += 1;
      if (step === 1) return Promise.resolve(json({ items: [], total: 0 }));
      if (step === 2) return Promise.resolve(json({}, 500));
      return new Promise<Response>((resolve) => (release = resolve));
    });
    const { container } = render(<AccountsPage />);
    await screen.findByText(text.empty);
    fireEvent.change(screen.getByLabelText(text.filter), { target: { value: 'lan' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: text.apply }));
    await waitFor(() => expect(skeletonRows(container)).toBe(5));
    expect(screen.queryByRole('alert')).toBeNull();
    release(json({ items: [person(1)], total: 1 }));
    await screen.findByText('nguoi1@example.test');
  });

  // PLAN-7/TK-03, SPEC-6/R-04: form tạo alias, hộp thoại xóa và khung chi tiết.
  const hubsRoute = (rest: (url: string, init?: RequestInit) => Response) => (url: string, init?: RequestInit) =>
    url === '/api/admin/hubs/selectable' ? json({ items: [{ id: 'hub-b-id', address: 'hub-b@example.test', load: 8, capacity: 30 }], default_hub_id: 'hub-b-id' }) : rest(url, init);

  it('SPEC-6/AC-12 bấm Tạo alias: form có bốn trường, nút "Tạo alias" là nút chính và nút "Hủy" là nút phụ', async () => {
    routes = hubsRoute(() => json({ items: [], total: 0 }));
    render(<AccountsPage />);
    fireEvent.click(await screen.findByRole('button', { name: text.actions.createAlias }));
    await screen.findByLabelText(text.create.hub);
    const form = screen.getByRole('form', { name: text.create.title });
    expect(form.className).toContain('admin-form');
    for (const label of [text.create.address, text.create.displayName, text.create.password, text.create.hub]) expect(within(form).getByLabelText(label)).toBeTruthy();
    expect(within(form).getByRole('button', { name: text.create.submit }).getAttribute('data-variant')).toBe('primary');
    expect(within(form).getByRole('button', { name: text.create.cancel }).getAttribute('data-variant')).toBe('secondary');
  });

  it('SPEC-6/AC-13 ACCOUNT_ADDRESS_EXISTS: hiện dòng lỗi bằng banner lỗi và form giữ nội dung đã nhập', async () => {
    routes = hubsRoute((_url, init) => (init?.method === 'POST' ? json({ code: 'ACCOUNT_ADDRESS_EXISTS' }, 409) : json({ items: [], total: 0 })));
    render(<AccountsPage />);
    fireEvent.click(await screen.findByRole('button', { name: text.actions.createAlias }));
    await screen.findByLabelText(text.create.hub);
    fireEvent.change(screen.getByLabelText(text.create.address), { target: { value: 'trung@example.test' } });
    fireEvent.change(screen.getByLabelText(text.create.displayName), { target: { value: 'Trung' } });
    fireEvent.click(screen.getByRole('button', { name: text.create.submit }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(text.create.errors.exists);
    expect(alert.className).toContain('ui-error-banner');
    expect((screen.getByLabelText(text.create.address) as HTMLInputElement).value).toBe('trung@example.test');
    expect((screen.getByLabelText(text.create.displayName) as HTMLInputElement).value).toBe('Trung');
  });

  // PLAN-7/TK-08, SPEC-6/R-04 (1.1.0): form tạo alias dạng popup trên lớp phủ.
  const openCreate = async () => {
    fireEvent.click(await screen.findByRole('button', { name: text.actions.createAlias }));
    await screen.findByLabelText(text.create.hub);
    return screen.getByRole('form', { name: text.create.title });
  };
  const fillCreate = (address: string, name: string, password: string) => {
    fireEvent.change(screen.getByLabelText(text.create.address), { target: { value: address } });
    fireEvent.change(screen.getByLabelText(text.create.displayName), { target: { value: name } });
    fireEvent.change(screen.getByLabelText(text.create.password), { target: { value: password } });
  };
  const posts = () => calls.filter((call) => call.init?.method === 'POST' && call.url === '/api/admin/aliases');

  it('SPEC-6/AC-12 bấm Tạo alias: popup giữa màn hình nằm trên lớp phủ chứa form bốn trường', async () => {
    routes = hubsRoute(() => json({ items: [], total: 0 }));
    render(<AccountsPage />);
    const form = await openCreate();
    const dialog = form.closest('[role="dialog"]') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.className).toContain('dialog-box');
    expect(dialog.closest('.dialog-overlay')).not.toBeNull();
  });

  it('SPEC-6/AC-42 tạo xong: popup đóng, danh sách tải lại đúng trang 1 với bộ lọc "lan" và có lan1@example.test, không có thông báo khác', async () => {
    let created = false;
    routes = hubsRoute((url, init) => {
      if (init?.method === 'POST') {
        created = true;
        return json({ state: 'enabled' }, 202);
      }
      return json({ items: created ? [{ ...DUNG, id: 'lan1-id', address: 'lan1@example.test', display_name: 'Lan' }] : [], total: created ? 1 : 0 });
    });
    render(<AccountsPage />);
    fireEvent.change(await screen.findByLabelText(text.filter), { target: { value: 'lan' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));
    await openCreate();
    fillCreate('lan1@example.test', 'Lan', 'Lan@12345');
    fireEvent.click(screen.getByRole('button', { name: text.create.submit }));
    await screen.findByText('lan1@example.test');
    await waitFor(() => expect(screen.queryByRole('form', { name: text.create.title })).toBeNull());
    const lastList = calls.filter((call) => call.url.startsWith('/api/admin/accounts')).at(-1)!.url;
    expect(lastList).toContain('page=1');
    expect(lastList).toContain('lan');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('SPEC-6/AC-43 bấm lớp phủ hay nhấn Esc không đóng popup và giữ nội dung; bấm Hủy thì đóng, không gọi API tạo', async () => {
    routes = hubsRoute(() => json({ items: [], total: 0 }));
    render(<AccountsPage />);
    const form = await openCreate();
    fireEvent.change(screen.getByLabelText(text.create.address), { target: { value: 'lan2@example.test' } });
    fireEvent.click(form.closest('.dialog-overlay') as HTMLElement);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.keyDown(form, { key: 'Escape' });
    expect(screen.getByRole('form', { name: text.create.title })).toBeTruthy();
    expect((screen.getByLabelText(text.create.address) as HTMLInputElement).value).toBe('lan2@example.test');
    fireEvent.click(screen.getByRole('button', { name: text.create.cancel }));
    expect(screen.queryByRole('form', { name: text.create.title })).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it('SPEC-6/AC-44 ACCOUNT_ADDRESS_EXISTS: popup vẫn mở, lỗi hiện bên trong popup và các ô giữ nội dung', async () => {
    routes = hubsRoute((_url, init) => (init?.method === 'POST' ? json({ code: 'ACCOUNT_ADDRESS_EXISTS' }, 409) : json({ items: [], total: 0 })));
    render(<AccountsPage />);
    await openCreate();
    fillCreate('lan0@example.test', 'Lan', 'Lan@12345');
    fireEvent.click(screen.getByRole('button', { name: text.create.submit }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(text.create.errors.exists);
    expect(alert.closest('[role="dialog"]')).not.toBeNull();
    expect((screen.getByLabelText(text.create.address) as HTMLInputElement).value).toBe('lan0@example.test');
  });

  it('SPEC-6/AC-45 bấm Tạo alias hai lần khi API chưa trả lời: nút khóa, hiện "Đang tạo…", đúng 1 lời gọi API tạo', async () => {
    let release: (response: Response) => void = () => {};
    routes = hubsRoute((_url, init) => (init?.method === 'POST' ? (new Promise<Response>((resolve) => (release = resolve)) as unknown as Response) : json({ items: [], total: 0 })));
    render(<AccountsPage />);
    await openCreate();
    fillCreate('lan5@example.test', 'Lan', 'Lan@12345');
    const submit = screen.getByRole('button', { name: text.create.submit });
    fireEvent.click(submit);
    await waitFor(() => expect(submit.textContent).toBe(text.create.submitting));
    expect(text.create.submitting).toBe('Đang tạo…');
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(submit);
    expect(posts()).toHaveLength(1);
    release(json({ state: 'enabled' }, 202));
  });

  it('SPEC-6/AC-46 mở lại popup sau lỗi rồi Hủy, và sau khi tạo xong: ba ô trống, không còn dòng lỗi', async () => {
    let fail = true;
    routes = hubsRoute((_url, init) => (init?.method === 'POST' ? (fail ? json({ code: 'ACCOUNT_ADDRESS_EXISTS' }, 409) : json({ state: 'enabled' }, 202)) : json({ items: [], total: 0 })));
    render(<AccountsPage />);
    const expectEmpty = () => {
      for (const label of [text.create.address, text.create.displayName, text.create.password]) expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe('');
      expect(screen.queryByRole('alert')).toBeNull();
    };
    await openCreate();
    fillCreate('lan0@example.test', 'Lan', 'Lan@12345');
    fireEvent.click(screen.getByRole('button', { name: text.create.submit }));
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: text.create.cancel }));
    await openCreate();
    expectEmpty();
    fail = false;
    fillCreate('lan4@example.test', 'Lan', 'Lan@12345');
    fireEvent.click(screen.getByRole('button', { name: text.create.submit }));
    await waitFor(() => expect(screen.queryByRole('form', { name: text.create.title })).toBeNull());
    await openCreate();
    expectEmpty();
  });

  it('SPEC-6/AC-14 bấm Xóa: hộp thoại nằm trong lớp phủ, nêu địa chỉ, nút xác nhận mang lớp nút nguy hiểm và có nút Hủy', async () => {
    routes = () => json({ items: [person(1)], total: 1 });
    const { container } = render(<AccountsPage />);
    fireEvent.click((await rowOf('nguoi1@example.test')).getByRole('button', { name: text.actions.delete }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.closest('.dialog-overlay')).not.toBeNull();
    expect(dialog.className).toContain('dialog-box');
    expect(dialog.textContent).toContain('nguoi1@example.test');
    expect(within(dialog).getByRole('button', { name: text.dialog.confirm }).className).toContain('dialog-confirm');
    expect(within(dialog).getByRole('button', { name: text.dialog.cancel })).toBeTruthy();
    expect(container.querySelector('.dialog-overlay')).not.toBeNull();
  });

  it('SPEC-6/AC-15 bấm Hủy: hộp thoại đóng và 0 lời gọi API xóa', async () => {
    routes = () => json({ items: [person(1)], total: 1 });
    render(<AccountsPage />);
    fireEvent.click((await rowOf('nguoi1@example.test')).getByRole('button', { name: text.actions.delete }));
    fireEvent.click(await screen.findByRole('button', { name: text.dialog.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes().filter((call) => call.init?.method === 'DELETE')).toHaveLength(0);
  });

  it('SPEC-6/AC-16 bấm vào địa chỉ: popup trên lớp phủ hiện địa chỉ, tên, vai trò, hub (nếu có), trạng thái và nút Đóng; Đóng thì popup đóng; không hub thì không có dòng hub', async () => {
    routes = () => json({ items: [person(1), person(2, { hub: null })], total: 2 });
    render(<AccountsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'nguoi1@example.test' }));
    const popup = await screen.findByRole('dialog', { name: text.detail.title });
    expect(popup.closest('.dialog-overlay')).not.toBeNull();
    expect(popup.className).toContain('dialog-box');
    expect(Array.from(popup.querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual([text.detail.address, text.detail.displayName, text.detail.role, text.detail.hub, text.detail.state]);
    fireEvent.click(within(popup).getByRole('button', { name: text.detail.close }));
    expect(screen.queryByRole('dialog', { name: text.detail.title })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'nguoi2@example.test' }));
    const second = await screen.findByRole('dialog', { name: text.detail.title });
    expect(Array.from(second.querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual([text.detail.address, text.detail.displayName, text.detail.role, text.detail.state]);
  });

  // PLAN-7/TK-09, SPEC-6/R-03, R-11 (2.0.0): đặt lại mật khẩu dạng popup, bỏ nút Chi tiết, bấm địa chỉ.
  const ME = { ...AN };
  const BINH = { ...AN, id: '6f1c2d3e-0000-4000-8000-0000000000b1', address: 'binh.admin@example.test', display_name: 'Binh' };
  const LAN0 = { ...DUNG, id: '6f1c2d3e-0000-4000-8000-0000000000c0', address: 'lan0@example.test', display_name: 'Lan' };
  const LAN1 = { ...DUNG, id: '6f1c2d3e-0000-4000-8000-0000000000c1', address: 'lan1@example.test', display_name: 'Lan 1' };
  const LAN9 = { ...DUNG, id: '6f1c2d3e-0000-4000-8000-0000000000c9', address: 'lan9@example.test', display_name: 'Lan 9', state: 'disabled' };
  const signIn = () => sessionStore.set({ address: ME.address, displayName: ME.display_name, role: 'admin', mustChangePassword: false, resetNotices: [] });
  const resetText = () => text.reset;
  const tempPosts = () => calls.filter((call) => call.init?.method === 'POST' && call.url.endsWith('/temporary-password'));
  const openReset = async (address: string) => {
    fireEvent.click((await rowOf(address)).getByRole('button', { name: text.actions.resetPassword }));
    return screen.findByRole('dialog', { name: resetText().title });
  };

  it('SPEC-6/AC-48 nút Đặt lại mật khẩu ở dòng khác (alias đang bật, alias đã tắt, admin khác), không ở dòng của chính mình; không dòng nào có nút Chi tiết', async () => {
    signIn();
    routes = () => json({ items: [ME, BINH, LAN0, LAN9], total: 4 });
    render(<AccountsPage />);
    for (const address of [LAN0.address, LAN9.address, BINH.address]) expect((await rowOf(address)).getByRole('button', { name: text.actions.resetPassword })).toBeTruthy();
    expect((await rowOf(LAN0.address)).getByRole('button', { name: text.actions.disable })).toBeTruthy();
    expect((await rowOf(LAN0.address)).getByRole('button', { name: text.actions.delete })).toBeTruthy();
    expect((await rowOf(ME.address)).queryByRole('button', { name: text.actions.resetPassword })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chi tiết' })).toBeNull();
  });

  it('Báo cáo kiểm thử A2: dòng của chính admin không có nút Khóa đăng nhập và Xóa; dòng khác vẫn có', async () => {
    signIn();
    routes = () => json({ items: [ME, LAN0], total: 2 });
    render(<AccountsPage />);
    expect((await rowOf(LAN0.address)).getByRole('button', { name: text.actions.disable })).toBeTruthy();
    const mine = await rowOf(ME.address);
    expect(mine.queryByRole('button', { name: text.actions.disable })).toBeNull();
    expect(mine.queryByRole('button', { name: text.actions.enable })).toBeNull();
    expect(mine.queryByRole('button', { name: text.actions.delete })).toBeNull();
  });

  it('SPEC-6/AC-49 bấm Đặt lại mật khẩu: popup trên lớp phủ nêu lan0@example.test, ô Mật khẩu tạm trống và che ký tự, nút chính khóa khi ô rỗng và có nút Hủy', async () => {
    signIn();
    routes = () => json({ items: [LAN0], total: 1 });
    render(<AccountsPage />);
    const popup = await openReset(LAN0.address);
    expect(popup.closest('.dialog-overlay')).not.toBeNull();
    expect(popup.className).toContain('dialog-box');
    expect(popup.textContent).toContain(LAN0.address);
    const input = within(popup).getByLabelText(resetText().password) as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.type).toBe('password');
    const submit = within(popup).getByRole('button', { name: resetText().submit }) as HTMLButtonElement;
    expect(submit.getAttribute('data-variant')).toBe('primary');
    expect(submit.disabled).toBe(true);
    fireEvent.change(input, { target: { value: ' ' } });
    expect(submit.disabled).toBe(false);
    expect(within(popup).getByRole('button', { name: resetText().cancel })).toBeTruthy();
  });

  it('SPEC-6/AC-50 đặt lại "Temp1234!" cho lan0: đúng 1 lời gọi với mật khẩu nguyên văn, popup hiện dòng xác nhận và nút Đóng; Đóng thì popup đóng', async () => {
    signIn();
    routes = (url, init) => (init?.method === 'POST' ? new Response(null, { status: 204 }) : json({ items: [LAN0], total: 1 }));
    render(<AccountsPage />);
    const popup = await openReset(LAN0.address);
    fireEvent.change(within(popup).getByLabelText(resetText().password), { target: { value: 'Temp1234!' } });
    fireEvent.click(within(popup).getByRole('button', { name: resetText().submit }));
    await within(popup).findByText(resetText().done(LAN0.address));
    expect(resetText().done(LAN0.address)).toBe('Đã đặt mật khẩu tạm cho lan0@example.test. Người dùng phải đổi mật khẩu ở lần đăng nhập sau.');
    expect(tempPosts()).toHaveLength(1);
    expect(tempPosts()[0]!.url).toBe(`/api/admin/accounts/${LAN0.id}/temporary-password`);
    expect(JSON.parse(tempPosts()[0]!.init!.body as string)).toEqual({ temporaryPassword: 'Temp1234!' });
    fireEvent.click(within(popup).getByRole('button', { name: resetText().close }));
    expect(screen.queryByRole('dialog', { name: resetText().title })).toBeNull();
  });

  it('SPEC-6/AC-51 "temp1234" bị từ chối hai luật: popup vẫn mở, hai dòng lỗi, ô giữ "temp1234"; 404 thì một dòng "Không đặt lại được mật khẩu. Hãy thử lại."', async () => {
    signIn();
    let notFound = false;
    routes = (_url, init) =>
      init?.method === 'POST'
        ? notFound
          ? json({ code: 'NOT_FOUND' }, 404)
          : json({ code: 'PASSWORD_POLICY_VIOLATED', details: { violations: ['missing_uppercase', 'missing_special'] } }, 400)
        : json({ items: [LAN0], total: 1 });
    render(<AccountsPage />);
    const popup = await openReset(LAN0.address);
    const input = within(popup).getByLabelText(resetText().password) as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'temp1234' } });
    fireEvent.click(within(popup).getByRole('button', { name: resetText().submit }));
    await waitFor(() => expect(within(popup).getAllByRole('alert')).toHaveLength(2));
    expect(input.value).toBe('temp1234');
    notFound = true;
    fireEvent.click(within(popup).getByRole('button', { name: resetText().submit }));
    await waitFor(() => expect(within(popup).getAllByRole('alert').map((alert) => alert.textContent)).toEqual(['Không đặt lại được mật khẩu. Hãy thử lại.']));
    expect(screen.getByRole('dialog', { name: resetText().title })).toBeTruthy();
  });

  it('SPEC-6/AC-52 bấm Đặt lại hai lần khi API chưa trả lời: nút khóa, hiện "Đang đặt lại…", đúng 1 lời gọi', async () => {
    signIn();
    let release: (response: Response) => void = () => {};
    routes = (_url, init) => (init?.method === 'POST' ? (new Promise<Response>((resolve) => (release = resolve)) as unknown as Response) : json({ items: [LAN0], total: 1 }));
    render(<AccountsPage />);
    const popup = await openReset(LAN0.address);
    fireEvent.change(within(popup).getByLabelText(resetText().password), { target: { value: 'Temp1234!' } });
    const submit = within(popup).getByRole('button', { name: resetText().submit });
    fireEvent.click(submit);
    await waitFor(() => expect(submit.textContent).toBe('Đang đặt lại…'));
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(submit);
    expect(tempPosts()).toHaveLength(1);
    release(new Response(null, { status: 204 }));
  });

  it('SPEC-6/AC-53 bấm lớp phủ hay nhấn Esc không đóng popup đặt lại và giữ "Temp1234!"; Hủy thì đóng, 0 lời gọi', async () => {
    signIn();
    routes = () => json({ items: [LAN0], total: 1 });
    render(<AccountsPage />);
    const popup = await openReset(LAN0.address);
    fireEvent.change(within(popup).getByLabelText(resetText().password), { target: { value: 'Temp1234!' } });
    fireEvent.click(popup.closest('.dialog-overlay') as HTMLElement);
    fireEvent.keyDown(popup, { key: 'Escape' });
    expect((within(screen.getByRole('dialog', { name: resetText().title })).getByLabelText(resetText().password) as HTMLInputElement).value).toBe('Temp1234!');
    fireEvent.click(within(popup).getByRole('button', { name: resetText().cancel }));
    expect(screen.queryByRole('dialog', { name: resetText().title })).toBeNull();
    expect(tempPosts()).toHaveLength(0);
  });

  it('SPEC-6/AC-54 địa chỉ là nút mở popup chi tiết của tài khoản đó', async () => {
    signIn();
    routes = () => json({ items: [LAN0], total: 1 });
    render(<AccountsPage />);
    const address = await screen.findByRole('button', { name: LAN0.address });
    expect(address.tagName).toBe('BUTTON');
    fireEvent.click(address);
    const popup = await screen.findByRole('dialog', { name: text.detail.title });
    expect(popup.textContent).toContain(LAN0.address);
  });

  it('SPEC-6/AC-56 mở lại popup đặt lại sau Hủy và sau khi đặt lại xong: nêu lan1, ô trống, không có dòng lỗi hay xác nhận', async () => {
    signIn();
    routes = (_url, init) => (init?.method === 'POST' ? new Response(null, { status: 204 }) : json({ items: [LAN0, LAN1], total: 2 }));
    render(<AccountsPage />);
    const expectFresh = async () => {
      const popup = await openReset(LAN1.address);
      expect(popup.textContent).toContain(LAN1.address);
      expect((within(popup).getByLabelText(resetText().password) as HTMLInputElement).value).toBe('');
      expect(within(popup).queryByRole('alert')).toBeNull();
      expect(within(popup).queryByText(resetText().done(LAN0.address))).toBeNull();
      fireEvent.click(within(popup).getByRole('button', { name: resetText().cancel }));
    };
    let popup = await openReset(LAN0.address);
    fireEvent.change(within(popup).getByLabelText(resetText().password), { target: { value: 'Temp1234!' } });
    fireEvent.click(within(popup).getByRole('button', { name: resetText().cancel }));
    await expectFresh();
    popup = await openReset(LAN0.address);
    fireEvent.change(within(popup).getByLabelText(resetText().password), { target: { value: 'Temp1234!' } });
    fireEvent.click(within(popup).getByRole('button', { name: resetText().submit }));
    await within(popup).findByText(resetText().done(LAN0.address));
    fireEvent.click(within(popup).getByRole('button', { name: resetText().close }));
    await expectFresh();
  });
});

describe('huy hiệu trạng thái tài khoản: nguồn CSS (PLAN-7/TK-38)', () => {
  it('SPEC-6/AC-08 "Đang bật" nền --surface-muted chữ --muted, không --accent và không màu xanh; "Đang chờ dọn" danger-soft; chấm 6px cùng màu chữ; viền 1px --border khi dòng hover', () => {
    const base = cssRules(accountsCss, '.account-state');
    expect(base).toContain('background: var(--surface-muted)');
    expect(base).toContain('color: var(--muted)');
    expect(cssRules(accountsCss, ".account-state[data-state='enabled']")).toBe('');
    expect(cssRules(accountsCss, ".account-state[data-state='cleanup_pending']")).toMatch(/background: var\(--danger-soft\);[\s\S]*color: var\(--danger-soft-text\)/);
    const dot = cssRules(accountsCss, '.account-state::before');
    expect(dot).toMatch(/content: ''/);
    expect(dot).toMatch(/width: 6px/);
    expect(dot).toMatch(/background: currentColor/);
    expect(cssRules(accountsCss, '.accounts-table tbody tr:hover .account-state')).toContain('border-color: var(--border)');
    expect(base).not.toContain('--accent');
  });
});
