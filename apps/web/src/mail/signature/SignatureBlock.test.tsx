import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { strings } from '../../i18n/vi';
import { routes } from '../../routes';
import { composeStrings } from '../compose-state';
import { mailRoutes } from '../mail-routes';
import { SignatureBlock } from './SignatureBlock';

const t = strings.signature;
const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const LOGO = `/api/mail/signature/logo/${'a'.repeat(64)}`;

describe('khối chữ ký xem trước', () => {
  afterEach(cleanup);

  it('SPEC-3/AC-156: chỉ hiện dạng xem trước, lọc lại HTML ở client (không script, onerror, ảnh ngoài), giữ logo của alias, in đậm, link và màu', () => {
    const html =
      `<p><b>Lan</b> <span style="color:#ff0000">đỏ</span> <a href="https://inapps.net" onclick="x()">InApps</a> <a href="tel:+84901234567">gọi</a>` +
      `<script>window.hacked=1</script><img src="https://x.com/a.png" alt="Logo X"><img src="${LOGO}" alt="Logo" onerror="x()"></p>`;
    const { container } = render(<SignatureBlock html={html} onEdit={() => undefined} onRemove={() => undefined} />);
    const preview = container.querySelector('[data-testid="signature-preview"]')!;
    expect(preview.querySelector('script')).toBeNull();
    expect(preview.querySelector('[onclick], [onerror]')).toBeNull();
    expect(preview.querySelector('b')?.textContent).toBe('Lan');
    expect((preview.querySelector('span') as HTMLElement).style.color).toBe('rgb(255, 0, 0)');
    expect(Array.from(preview.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual(['https://inapps.net', 'tel:+84901234567']);
    expect(Array.from(preview.querySelectorAll('img')).map((img) => img.getAttribute('src'))).toEqual([LOGO]);
    expect(preview.getAttribute('contenteditable')).toBeNull();
    expect(screen.getByRole('button', { name: t.edit })).toBeTruthy();
    expect(screen.getByRole('button', { name: t.removeFromMessage })).toBeTruthy();
  });

  it('SPEC-3/AC-159: bấm vào khối không mở ô sửa; chỉ nút Sửa gọi onEdit và nút Gỡ khỏi thư này gọi onRemove', () => {
    const onEdit = vi.fn();
    const onRemove = vi.fn();
    const { container } = render(<SignatureBlock html="<p>Lan</p>" onEdit={onEdit} onRemove={onRemove} />);
    fireEvent.click(container.querySelector('[data-testid="signature-preview"]')!);
    expect(onEdit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: t.edit }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: t.removeFromMessage }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe('bản soạn có chữ ký', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let sends: Array<Record<string, unknown>>;
  let signature: { html: string; autoInsert: boolean; logo: null | { sha256: string; type: string } };

  const open = (path = '/mail/compose') => {
    const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const send = () => fireEvent.click(screen.getByRole('button', { name: composeStrings.send }));

  beforeEach(() => {
    sends = [];
    signature = { html: '<p>Lan Nguyễn – 0901 234 567 – InApps</p>', autoInsert: true, logo: null };
    sessionStore.set(alias);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/send') {
        sends.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return json(200, { messageId: 'g1' });
      }
      if (url.pathname === '/api/mail/signature' && (init?.method ?? 'GET') === 'GET') return json(200, signature);
      if (url.pathname === '/api/mail/signature' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { html: string; autoInsert: boolean };
        signature = { ...signature, ...body };
        return json(200, { html: body.html, autoInsert: body.autoInsert, stripped: false });
      }
      if (url.pathname === '/api/mail/messages/m1/compose') {
        const mode = url.searchParams.get('mode');
        return json(200, {
          to: ['x@example.test'],
          cc: [],
          subject: mode === 'forward' ? 'Fwd: Plan' : 'Re: Plan',
          quote: { from: 'X <x@example.test>', to: ['an@example.test'], cc: [], date: 'Tue, 27 Oct 2026', subject: 'Plan', contentType: 'text', content: 'Thư gốc <b>x</b>' },
          attachments: [],
        });
      }
      return json(404);
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-3/AC-156: Reply có khối chữ ký dưới thân và trên phần trích; gửi signature true, thân nguyên văn và quotedText tách riêng', async () => {
    open('/mail/compose/m1?mode=reply');
    const block = await screen.findByTestId('signature-preview');
    const body = screen.getByLabelText(composeStrings.body);
    const quote = await screen.findByTestId('compose-quote');
    expect(body.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(block.compareDocumentPosition(quote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect((body as HTMLTextAreaElement).value).toBe('');
    type(composeStrings.body, '<b>Giá</b>');
    send();
    await screen.findByText('Message sent');
    expect(sends[0]).toMatchObject({ bodyText: '<b>Giá</b>', signature: true, reply: { messageId: 'm1', mode: 'reply' } });
    expect(String(sends[0]?.quotedText)).toContain('> Thư gốc <b>x</b>');
    expect(String(sends[0]?.bodyText)).not.toContain('Thư gốc');
  });

  it('SPEC-3/AC-156: Forward gửi quotedText và signature true', async () => {
    open('/mail/compose/m1?mode=forward');
    await screen.findByTestId('signature-preview');
    type(composeStrings.to, 'n@example.test');
    send();
    await screen.findByText('Message sent');
    expect(sends[0]).toMatchObject({ signature: true, reply: { messageId: 'm1', mode: 'forward' } });
    expect(String(sends[0]?.quotedText)).toContain('Thư gốc <b>x</b>');
  });

  it('SPEC-3/AC-157: Gỡ khỏi thư này gửi không signature và hiện "Chèn chữ ký"; bấm lại thì có khối và signature true', async () => {
    open();
    await screen.findByTestId('signature-preview');
    expect(screen.queryByRole('button', { name: t.insert })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.removeFromMessage }));
    expect(screen.queryByTestId('signature-preview')).toBeNull();
    type(composeStrings.to, 'x@example.test');
    send();
    await screen.findByText('Message sent');
    expect(sends[0]).not.toHaveProperty('signature');
    cleanup();
    open();
    await screen.findByTestId('signature-preview');
    fireEvent.click(screen.getByRole('button', { name: t.removeFromMessage }));
    fireEvent.click(screen.getByRole('button', { name: t.insert }));
    expect(screen.getByTestId('signature-preview')).toBeTruthy();
    type(composeStrings.to, 'x@example.test');
    send();
    await waitFor(() => expect(sends).toHaveLength(2));
    expect(sends[1]).toMatchObject({ signature: true });
  });

  it('SPEC-3/AC-158: cờ tự chèn tắt hay chữ ký rỗng thì bản soạn không có khối chữ ký và không có nút "Chèn chữ ký"', async () => {
    signature = { ...signature, autoInsert: false };
    open();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/mail/signature', expect.anything()));
    await screen.findByLabelText(composeStrings.body);
    expect(screen.queryByTestId('signature-preview')).toBeNull();
    expect(screen.queryByRole('button', { name: t.insert })).toBeNull();
    cleanup();
    signature = { html: '', autoInsert: true, logo: null };
    open();
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/mail/signature')).toHaveLength(2));
    await screen.findByLabelText(composeStrings.body);
    expect(screen.queryByTestId('signature-preview')).toBeNull();
    cleanup();
    signature = { html: `<img src="${LOGO}" alt="Logo">`, autoInsert: true, logo: { sha256: 'a'.repeat(64), type: 'image/png' } };
    open();
    expect(await screen.findByTestId('signature-preview')).toBeTruthy();
  });

  it('SPEC-3/AC-159: Sửa mở trang chữ ký ngay trên bản soạn, giữ người nhận và thân; sau khi lưu và quay lại khối hiện chữ ký mới', async () => {
    open();
    await screen.findByTestId('signature-preview');
    type(composeStrings.to, 'k@example.test');
    type(composeStrings.body, 'Chào anh');
    fireEvent.click(screen.getByTestId('signature-preview'));
    expect(screen.queryByRole('textbox', { name: t.editorLabel })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.edit }));
    const dialog = await screen.findByRole('dialog', { name: t.title });
    const editor = await within(dialog).findByRole('textbox', { name: t.editorLabel });
    await waitFor(() => expect(editor.textContent).toContain('Lan Nguyễn'));
    editor.innerHTML = '<p>Lan Nguyễn mới</p>';
    fireEvent.input(editor);
    fireEvent.click(within(dialog).getByRole('button', { name: t.save }));
    await within(dialog).findByText(t.saved);
    fireEvent.click(within(dialog).getByRole('button', { name: t.backToCompose }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((screen.getByLabelText(composeStrings.to) as HTMLInputElement).value).toBe('k@example.test');
    expect((screen.getByLabelText(composeStrings.body) as HTMLTextAreaElement).value).toBe('Chào anh');
    await waitFor(() => expect(screen.getByTestId('signature-preview').textContent).toContain('Lan Nguyễn mới'));
    send();
    await screen.findByText('Message sent');
    expect(sends[0]).toMatchObject({ to: ['k@example.test'], bodyText: 'Chào anh', signature: true });
  });
});
