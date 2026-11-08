import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../../i18n/vi';
import { AccountsPage } from './AccountsPage';

const text = strings.admin.accounts;
const admin = text.createAdmin;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const AN = { id: 'a1', address: 'an.admin@example.test', display_name: 'An Admin', hub: null, role: 'admin', state: 'enabled' };
const CUONG = { id: 'a-new', address: 'cuong.admin@example.test', display_name: 'Cường', hub: null, role: 'admin', state: 'enabled' };

interface Call {
  url: string;
  init: RequestInit | undefined;
}

describe('popup Tạo admin (SPEC-6/R-13)', () => {
  const calls: Call[] = [];
  let created: () => Response | Promise<Response>;
  let listed: (url: URL) => unknown;

  beforeEach(() => {
    calls.length = 0;
    listed = () => ({ items: [AN], total: 1 });
    created = () => json({ account_id: 'a-new', state: 'enabled', hub: null }, 201);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init });
        if (url.startsWith('/api/admin/admins')) return created();
        return json(listed(new URL(url, 'http://x')));
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const createCalls = () => calls.filter((call) => call.url === '/api/admin/admins');
  const open = async () => {
    fireEvent.click(await screen.findByRole('button', { name: admin.open }));
    return screen.getByRole('dialog', { name: admin.title });
  };
  const fill = (dialog: HTMLElement, address: string, name: string, password: string) => {
    fireEvent.change(within(dialog).getByLabelText(admin.address), { target: { value: address } });
    fireEvent.change(within(dialog).getByLabelText(admin.displayName), { target: { value: name } });
    fireEvent.change(within(dialog).getByLabelText(admin.password), { target: { value: password } });
  };

  it('SPEC-6/AC-60 bấm "Tạo admin": popup trên lớp phủ có ba ô trống, mật khẩu che, không có ô Hub, nút "Tạo admin" chính và "Hủy"', async () => {
    render(<AccountsPage />);
    const dialog = await open();

    expect(dialog.closest('.dialog-overlay')).not.toBeNull();
    const fields = within(dialog).getAllByRole('textbox').concat([within(dialog).getByLabelText(admin.password)]);
    expect(fields).toHaveLength(3);
    for (const label of [admin.address, admin.displayName, admin.password]) expect((within(dialog).getByLabelText(label) as HTMLInputElement).value).toBe('');
    expect(within(dialog).getByLabelText(admin.password).getAttribute('type')).toBe('password');
    expect(within(dialog).queryByLabelText(text.create.hub)).toBeNull();
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    expect(within(dialog).getByRole('button', { name: admin.submit }).dataset.variant).toBe('primary');
    expect(within(dialog).getByRole('button', { name: text.create.cancel })).toBeTruthy();
  });

  it('SPEC-6/AC-61 trang 1 bộ lọc "admin", API 201: đúng 1 lời gọi, popup đóng, danh sách tải lại trang 1 bộ lọc "admin" có tài khoản mới vai trò Admin, hub trống', async () => {
    let done = false;
    listed = () => ({ items: done ? [AN, CUONG] : [AN], total: done ? 2 : 1 });
    created = () => {
      done = true;
      return json({ account_id: 'a-new', state: 'enabled', hub: null }, 201);
    };
    render(<AccountsPage />);
    fireEvent.change(await screen.findByLabelText(text.filter), { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: text.apply }));
    await screen.findByText(AN.address);

    const dialog = await open();
    fill(dialog, 'cuong.admin@example.test', 'Cường', 'Cuong@12345');
    fireEvent.click(within(dialog).getByRole('button', { name: admin.submit }));

    const row = (await screen.findByText('cuong.admin@example.test')).closest('tr') as HTMLElement;
    expect(createCalls()).toHaveLength(1);
    expect(JSON.parse(String(createCalls()[0]!.init?.body))).toEqual({ address: 'cuong.admin@example.test', display_name: 'Cường', password: 'Cuong@12345' });
    expect(screen.queryByRole('dialog')).toBeNull();
    const last = new URL(calls.filter((call) => call.url.startsWith('/api/admin/accounts')).at(-1)!.url, 'http://x');
    expect(last.searchParams.get('page')).toBe('1');
    expect(last.searchParams.get('filter')).toBe('admin');
    expect(within(row).getByText(text.roles.admin!)).toBeTruthy();
    expect(row.querySelector(`[data-label="${text.columns.hub}"]`)?.textContent).toBe(text.noHub);
  });

  it('SPEC-6/AC-62 400 hai lỗi đầu vào: popup mở, hai dòng lỗi cùng lúc, giữ nội dung; 409 group: dòng xung đột có "sales@example.test"; 0 tài khoản mới', async () => {
    created = () =>
      json({ code: 'INVALID_ACCOUNT_INPUT', message: 'invalid', details: { errors: { display_name: ['empty'], password: ['min_length'] } } }, 400);
    render(<AccountsPage />);
    const dialog = await open();
    fill(dialog, 'cuong.admin@example.test', '', 'abc');
    fireEvent.click(within(dialog).getByRole('button', { name: admin.submit }));

    const alerts = await within(dialog).findAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent)).toEqual([text.create.fields.display_name!.empty, text.create.passwordRule('min_length')]);
    expect((within(dialog).getByLabelText(admin.address) as HTMLInputElement).value).toBe('cuong.admin@example.test');
    expect((within(dialog).getByLabelText(admin.password) as HTMLInputElement).value).toBe('abc');

    created = () => json({ code: 'DIRECTORY_ADDRESS_CONFLICT', message: 'conflict', details: { holder: 'group', address: 'sales@example.test' } }, 409);
    fill(dialog, 'sales@example.test', 'Sales', 'Sales@12345');
    fireEvent.click(within(dialog).getByRole('button', { name: admin.submit }));
    await within(dialog).findByText((content) => content.includes('sales@example.test'));
    expect(screen.getByRole('dialog', { name: admin.title })).toBeTruthy();
    expect(screen.queryByText('cuong.admin@example.test', { selector: 'button' })).toBeNull();
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it('SPEC-6/AC-63 API chưa trả lời: nút khóa "Đang tạo…", bấm hai lần 1 lời gọi; lớp phủ và Esc không đóng; mở lại sau "Hủy" ba ô trống', async () => {
    let answer: (response: Response) => void = () => undefined;
    created = () => new Promise<Response>((resolve) => (answer = resolve));
    render(<AccountsPage />);
    let dialog = await open();
    fill(dialog, 'cuong.admin@example.test', 'Cường', 'Cuong@12345');
    fireEvent.click(within(dialog).getByRole('button', { name: admin.submit }));
    const busy = await within(dialog).findByRole('button', { name: admin.submitting });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(busy);
    expect(createCalls()).toHaveLength(1);

    fireEvent.click(dialog.closest('.dialog-overlay')!);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: admin.title })).toBeTruthy();

    await act(async () => answer(json({ code: 'X' }, 500)));
    fireEvent.click(within(dialog).getByRole('button', { name: text.create.cancel }));
    expect(screen.queryByRole('dialog')).toBeNull();
    dialog = await open();
    for (const label of [admin.address, admin.displayName, admin.password]) expect((within(dialog).getByLabelText(label) as HTMLInputElement).value).toBe('');
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });
});
