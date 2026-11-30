import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { strings } from '../../i18n/vi';
import { routes } from '../../routes';
import { mailRoutes } from '../mail-routes';

const t = strings.signature;
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('trang Cài đặt chữ ký', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let getAnswer: () => Promise<Response> | Response;
  let putAnswer: (body: Record<string, unknown>) => Response;
  let puts: Array<Record<string, unknown>>;
  let logoPuts: number;

  const open = (path = '/mail/signature') => {
    const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const editor = () => screen.findByRole('textbox', { name: t.editorLabel });

  beforeEach(() => {
    puts = [];
    logoPuts = 0;
    getAnswer = () => json(200, { html: '<p>Lan</p>', autoInsert: true, logo: null });
    putAnswer = (body) => json(200, { html: body.html, autoInsert: body.autoInsert, stripped: false });
    sessionStore.set(alias);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/signature/logo') {
        logoPuts += 1;
        return json(200, { sha256: 'b'.repeat(64), type: 'image/png' });
      }
      if (url.pathname === '/api/mail/signature' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        puts.push(body);
        return putAnswer(body);
      }
      if (url.pathname === '/api/mail/signature') return getAnswer();
      return json(404);
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-3/AC-164: menu tài khoản ở thanh phiên có mục "Chữ ký" mở trang "Chữ ký"; lưu lỗi hiện banner và nội dung đang soạn giữ nguyên', async () => {
    const router = open('/inbox');
    await waitFor(() => expect(document.querySelector('[data-session-part="menu"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[data-session-part="menu"]')!);
    fireEvent.click(screen.getByRole('menuitem', { name: t.title }));
    expect(router.state.location.pathname).toBe('/mail/signature');
    expect(await screen.findByRole('heading', { name: t.title })).toBeTruthy();
    const box = await editor();
    await waitFor(() => expect(box.textContent).toBe('Lan'));
    box.innerHTML = '<p>Lan Nguyễn đang gõ</p>';
    fireEvent.input(box);
    putAnswer = () => json(500, { code: 'INTERNAL' });
    fireEvent.click(screen.getByRole('button', { name: t.save }));
    expect((await screen.findByRole('alert')).textContent).toContain(t.saveFailed);
    expect(box.textContent).toBe('Lan Nguyễn đang gõ');
  });

  it('SPEC-3/AC-164: phiên admin không có mục "Chữ ký" trong menu', async () => {
    sessionStore.set({ ...alias, role: 'admin' });
    open('/admin');
    await waitFor(() => expect(document.querySelector('[data-session-part="menu"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[data-session-part="menu"]')!);
    expect(screen.getByRole('menuitem', { name: strings.changePassword.title })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: t.title })).toBeNull();
  });

  it('SPEC-3/AC-160: cờ tự chèn chưa từng đặt hiện bật; lưu "Lan" mà không chạm cờ gửi autoInsert true', async () => {
    getAnswer = () => json(200, { html: '', autoInsert: true, logo: null });
    open();
    const box = await editor();
    expect((screen.getByRole('checkbox', { name: t.autoInsert }) as HTMLInputElement).checked).toBe(true);
    box.innerHTML = 'Lan';
    fireEvent.input(box);
    fireEvent.click(screen.getByRole('button', { name: t.save }));
    await screen.findByText(t.saved);
    expect(puts).toEqual([{ html: 'Lan', autoInsert: true }]);
  });

  it('SPEC-3/AC-160: tắt cờ rồi lưu gửi autoInsert false', async () => {
    open();
    await editor();
    fireEvent.click(screen.getByRole('checkbox', { name: t.autoInsert }));
    fireEvent.click(screen.getByRole('button', { name: t.save }));
    await screen.findByText(t.saved);
    expect(puts[0]).toMatchObject({ autoInsert: false });
  });

  it('SPEC-3/AC-153: bộ lọc gỡ bớt thì hiện "Một số định dạng không được hỗ trợ đã bị bỏ." và ô soạn hiện bản đã lọc', async () => {
    putAnswer = () => json(200, { html: '<p>sạch</p>', autoInsert: true, stripped: true });
    open();
    const box = await editor();
    box.innerHTML = '<p>sạch</p><script>x</script>';
    fireEvent.input(box);
    fireEvent.click(screen.getByRole('button', { name: t.save }));
    expect(await screen.findByText('Một số định dạng không được hỗ trợ đã bị bỏ.')).toBeTruthy();
    expect(box.innerHTML).toBe('<p>sạch</p>');
  });

  it('SPEC-3/AC-163: chữ ký quá dài bị server từ chối thì báo và giữ nội dung đang soạn', async () => {
    putAnswer = () => json(400, { code: 'SIGNATURE_TOO_LONG' });
    open();
    const box = await editor();
    box.innerHTML = '<p>dài</p>';
    fireEvent.input(box);
    fireEvent.click(screen.getByRole('button', { name: t.save }));
    expect((await screen.findByRole('alert')).textContent).toContain(t.tooLong);
    expect(box.innerHTML).toBe('<p>dài</p>');
  });

  it('SPEC-3/AC-154: GIF và PNG 204 801 byte bị từ chối ở trình duyệt với câu của logo; PNG 204 800 byte và JPG được tải', async () => {
    open();
    await editor();
    const choose = (file: File) => fireEvent.change(screen.getByLabelText(t.logoInput), { target: { files: [file] } });
    const big = (size: number, type: string) => new File([new Uint8Array(size)], 'a', { type });
    choose(big(10, 'image/gif'));
    expect((await screen.findByText('Logo phải là PNG hoặc JPG, tối đa 200 KB.')).tagName).toBeTruthy();
    choose(big(204_801, 'image/png'));
    expect(logoPuts).toBe(0);
    choose(big(204_800, 'image/png'));
    await waitFor(() => expect(logoPuts).toBe(1));
    choose(big(50_000, 'image/jpeg'));
    await waitFor(() => expect(logoPuts).toBe(2));
  });

  it('SPEC-3/AC-154: server từ chối logo (LOGO_INVALID) cũng hiện câu của logo', async () => {
    fetchMock.mockImplementationOnce(async () => json(200, { html: '', autoInsert: true, logo: null }));
    open();
    await editor();
    fetchMock.mockImplementationOnce(async () => json(400, { code: 'LOGO_INVALID' }));
    fireEvent.change(screen.getByLabelText(t.logoInput), { target: { files: [new File([new Uint8Array(10)], 'a.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Logo phải là PNG hoặc JPG, tối đa 200 KB.')).toBeTruthy();
  });

  it('SPEC-3/R-34: đang tải hiện skeleton, chữ ký trống hiện gợi ý "Thêm tên, số điện thoại, công ty…"', async () => {
    let release: (response: Response) => void = () => undefined;
    getAnswer = () => new Promise<Response>((resolve) => (release = resolve));
    open();
    expect(await screen.findByText(t.loading)).toBeTruthy();
    expect(document.querySelectorAll('[data-skeleton-row]').length).toBeGreaterThan(0);
    release(json(200, { html: '', autoInsert: true, logo: null }));
    const box = await editor();
    expect(box.getAttribute('data-placeholder')).toBe('Thêm tên, số điện thoại, công ty…');
    expect(box.getAttribute('contenteditable')).toBe('true');
  });

  it('SPEC-3/R-34: thanh công cụ có Đậm, Nghiêng, Màu chữ, Link, Chèn logo theo thứ tự, nhắc logo tối đa 200 KB và có nút Quay lại bản soạn', async () => {
    open();
    await editor();
    const toolbar = screen.getByRole('toolbar');
    expect(Array.from(toolbar.querySelectorAll('button')).map((button) => button.textContent)).toEqual(['Đậm', 'Nghiêng', 'Màu chữ', 'Link', 'Chèn logo']);
    expect(screen.getByText('Logo PNG hoặc JPG, tối đa 200 KB')).toBeTruthy();
    expect(screen.getByRole('link', { name: t.backToCompose }).getAttribute('href')).toBe('/mail/compose');
  });
});
