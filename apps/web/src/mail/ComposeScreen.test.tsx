import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { routes } from '../routes';
import { composeStrings } from './compose-state';
import { mailRoutes } from './mail-routes';

const alias = { address: 'an@example.test', displayName: 'Nguyen An', role: 'alias', mustChangePassword: false, resetNotices: [] } as const;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('màn hình soạn thư', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let sends: Array<Record<string, unknown>>;
  let sendResponses: Array<() => Response>;

  const open = (path = '/mail/compose') => {
    const router = createMemoryRouter([...mailRoutes, ...routes], { initialEntries: [path] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const send = () => fireEvent.click(screen.getByRole('button', { name: composeStrings.send }));

  beforeEach(() => {
    sends = [];
    sendResponses = [];
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/api/mail/send') {
        sends.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return (sendResponses.shift() ?? (() => json(200, { messageId: 'g1' })))();
      }
      if (url.pathname === '/api/mail/messages/m1/compose') {
        const mode = url.searchParams.get('mode');
        return json(200, {
          to: ['x@example.test'],
          cc: mode === 'replyAll' ? ['z@example.test'] : [],
          subject: mode === 'forward' ? 'Fwd: Plan' : 'Re: Plan',
          quote: { from: 'X <x@example.test>', to: ['an@example.test'], cc: [], date: 'Tue, 27 Oct 2026', subject: 'Plan', contentType: 'text', content: 'Gốc' },
          attachments: mode === 'forward' ? [{ id: '1.2', name: 'a.pdf', size: 10, mimeType: 'application/pdf' }] : [],
        });
      }
      return json(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(alias);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-3/AC-20: người nhận "abc@" thì bấm Send không gửi và ô To được tô báo lỗi', async () => {
    open();
    type(composeStrings.to, 'abc@');
    send();
    expect(screen.getByLabelText(composeStrings.to).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toContain(composeStrings.invalidRecipient);
    expect(sends).toHaveLength(0);
  });

  it('SPEC-3/AC-71: chỉ có Bcc 1 người, không có To thì không gửi và ô To được tô báo lỗi', async () => {
    open();
    type(composeStrings.bcc, 'b@example.test');
    send();
    expect(screen.getByLabelText(composeStrings.to).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByLabelText(composeStrings.bcc).getAttribute('aria-invalid')).not.toBe('true');
    expect(sends).toHaveLength(0);
  });

  it('SPEC-3/AC-21: bấm Send hai lần liên tiếp chỉ một request, hiện "Message sent"; Retry sau lỗi dùng cùng idempotencyKey', async () => {
    let release: (r: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => (release = resolve));
    sendResponses.push(() => json(503, { code: 'SERVICE_UNAVAILABLE' }));
    const normal = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input) === '/api/mail/send' && sends.length === 0) {
        sends.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return pending;
      }
      return (normal as typeof fetch)(input, init);
    });
    open();
    type(composeStrings.to, 'x@example.test');
    send();
    send();
    expect(sends).toHaveLength(1);
    release(json(503, { code: 'SERVICE_UNAVAILABLE' }));
    const retry = await screen.findByRole('button', { name: composeStrings.retry });
    expect((screen.getByLabelText(composeStrings.to) as HTMLInputElement).value).toBe('x@example.test');
    sendResponses.length = 0;
    fireEvent.click(retry);
    expect(await screen.findByText('Message sent')).toBeTruthy();
    expect(sends).toHaveLength(2);
    expect(sends[1]?.idempotencyKey).toBe(sends[0]?.idempotencyKey);
    expect(sends[0]?.to).toEqual(['x@example.test']);
  });

  it('SPEC-3/AC-21: Ctrl+Enter gửi thư như bấm Send', async () => {
    open();
    type(composeStrings.to, 'x@example.test');
    fireEvent.keyDown(screen.getByLabelText(composeStrings.body), { key: 'Enter', ctrlKey: true });
    expect(await screen.findByText('Message sent')).toBeTruthy();
    expect(sends).toHaveLength(1);
  });

  it('SPEC-3/AC-95: tiêu đề và nội dung rỗng vẫn gửi và hiện "Message sent"; 100 người nhận được gửi hết', async () => {
    open();
    const many = Array.from({ length: 100 }, (_, i) => `u${i}@example.test`);
    type(composeStrings.to, many.join(', '));
    send();
    expect(await screen.findByText('Message sent')).toBeTruthy();
    expect(sends[0]).toMatchObject({ subject: '', bodyText: '' });
    expect(sends[0]?.to).toEqual(many);
  });

  it('SPEC-3/AC-26: Reply điền To, tiêu đề, phần trích và gửi kèm reply.mode', async () => {
    open('/mail/compose/m1?mode=reply');
    await waitFor(() => expect((screen.getByLabelText(composeStrings.to) as HTMLInputElement).value).toBe('x@example.test'));
    expect((screen.getByLabelText(composeStrings.subject) as HTMLInputElement).value).toBe('Re: Plan');
    expect((screen.getByLabelText(composeStrings.body) as HTMLTextAreaElement).value).toContain('> Gốc');
    send();
    expect(await screen.findByText('Message sent')).toBeTruthy();
    expect(sends[0]?.reply).toEqual({ messageId: 'm1', mode: 'reply' });
    expect(sends[0]).not.toHaveProperty('forwardAttachmentIds');
  });

  it('SPEC-3/AC-27: Reply all điền Cc từ thư gốc', async () => {
    open('/mail/compose/m1?mode=replyAll');
    await waitFor(() => expect((screen.getByLabelText(composeStrings.cc) as HTMLInputElement).value).toBe('z@example.test'));
    send();
    await screen.findByText('Message sent');
    expect(sends[0]).toMatchObject({ cc: ['z@example.test'], reply: { messageId: 'm1', mode: 'replyAll' } });
  });

  it('SPEC-3/AC-28: Forward bỏ đính kèm gốc thì gửi forwardAttachmentIds rỗng', async () => {
    open('/mail/compose/m1?mode=forward');
    const box = await screen.findByRole('checkbox', { name: /a\.pdf/ });
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(box);
    type(composeStrings.to, 'n@example.test');
    send();
    await screen.findByText('Message sent');
    expect(sends[0]).toMatchObject({ reply: { messageId: 'm1', mode: 'forward' }, forwardAttachmentIds: [] });
  });

  it('SPEC-3/AC-29: 413 MESSAGE_TOTAL_EXCEEDED hiện thông báo tổng thư quá 25 MB và giữ bản soạn', async () => {
    sendResponses.push(() => json(413, { code: 'PAYLOAD_TOO_LARGE', details: { reason: 'MESSAGE_TOTAL_EXCEEDED' } }));
    open();
    type(composeStrings.to, 'x@example.test');
    send();
    expect((await screen.findByRole('alert')).textContent).toContain(composeStrings.errors.totalExceeded);
    expect((screen.getByLabelText(composeStrings.to) as HTMLInputElement).value).toBe('x@example.test');
  });

  it('SPEC-3/AC-41: 409 ATTACHMENTS_UPLOADING hiện "Attachments are still uploading."', async () => {
    sendResponses.push(() => json(409, { code: 'CONFLICT', details: { reason: 'ATTACHMENTS_UPLOADING' } }));
    open();
    type(composeStrings.to, 'x@example.test');
    send();
    expect((await screen.findByRole('alert')).textContent).toContain('Attachments are still uploading.');
  });
});
