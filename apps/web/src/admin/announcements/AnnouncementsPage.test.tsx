import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../../auth/session-store';
import { preferencesStore } from '../../ui/preferences';
import { routes } from '../../routes';

const admin = { address: 'qt@example.test', displayName: 'Quản trị', role: 'admin', mustChangePassword: false, resetNotices: [] } as const;
const ID = 'a1';

const respond = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
type Handler = (body: Record<string, unknown>) => Response | Promise<Response>;

// PLAN-7/TK-26, SPEC-6/R-22, R-25: trang Thông báo.
describe('trang Thông báo (PLAN-7/TK-26)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let handlers: Record<string, Handler> = {};
  const keyOf = (input: unknown, init?: RequestInit) => {
    const path = new URL(String(input), 'http://web.test').pathname;
    const method = init?.method ?? 'GET';
    if (path.startsWith('/api/admin/announcements/')) return `${method} status`;
    if (path === '/api/admin/announcements' && method === 'POST') {
      return (JSON.parse(String(init?.body)) as { confirm?: boolean }).confirm === true ? 'send' : 'ask';
    }
    return `${method} ${path}`;
  };
  const calls = (key: string) => fetchMock.mock.calls.filter(([input, init]) => keyOf(input, init) === key);
  const bodyOf = (call: Parameters<typeof fetch>) => JSON.parse(String(call[1]?.body)) as Record<string, unknown>;

  beforeEach(() => {
    handlers = {};
    sessionStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const handler = handlers[keyOf(input, init)];
      return handler ? handler(body) : respond(404);
    });
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(admin);
    preferencesStore.set({ lang: 'vi' });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    preferencesStore.set({ lang: 'vi' });
  });

  const open = (entry = '/admin/announcements') => {
    const router = createMemoryRouter(routes, { initialEntries: [entry] });
    render(<RouterProvider router={router} />);
    return router;
  };
  const subject = () => screen.getByRole('textbox', { name: 'Tiêu đề' }) as HTMLInputElement;
  const body = () => screen.getByRole('textbox', { name: 'Nội dung' }) as HTMLTextAreaElement;
  const compose = async (s: string, b: string) => {
    await screen.findByRole('textbox', { name: 'Tiêu đề' });
    fireEvent.change(subject(), { target: { value: s } });
    fireEvent.change(body(), { target: { value: b } });
  };
  const ask = (n = 12) => (handlers.ask = (input) => respond(200, { n, prompt: `Gửi ${String(input.subject).trim()} tới ${n} alias?` }));
  const status = (sent: number, failures: { address: string; error_text: string }[] = [], total = 12) => ({
    recipient_count: total,
    sent_count: sent,
    failures: failures.map((failure, index) => ({ account_id: `f${index}`, ...failure })),
  });

  it('SPEC-6/AC-94 "Gửi" hỏi N rồi hộp thoại "Gửi Nghỉ lễ tới 12 alias?" có "Xác nhận gửi" và "Hủy"; "Hủy" về soạn, giữ nội dung, 0 lời gọi gửi có xác nhận', async () => {
    ask();
    open();
    await compose('Nghỉ lễ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Gửi Nghỉ lễ tới 12 alias?')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Xác nhận gửi' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(subject().value).toBe('Nghỉ lễ');
    expect(body().value).toBe('Văn phòng nghỉ ngày 2/9.');
    expect(bodyOf(calls('ask')[0]!)).toEqual({ subject: 'Nghỉ lễ', body: 'Văn phòng nghỉ ngày 2/9.', confirm: false });
    expect(calls('send')).toHaveLength(0);
  });

  it('SPEC-6/AC-95 "Xác nhận gửi" hai lần: 1 lời gọi, nút khóa; "Đang gửi… Đã gửi S/12" hỏi lại mỗi 2 giây; rồi "Đã gửi 11/12 alias.", bảng lỗi lan3, nút "Gửi lại cho các alias lỗi"', async () => {
    ask();
    let release: () => void = () => undefined;
    handlers.send = () => new Promise((resolve) => (release = () => resolve(respond(202, { announcement_id: ID }))));
    let polls = 0;
    handlers['GET status'] = () => {
      polls += 1;
      return respond(200, polls < 3 ? status(polls * 4) : status(11, [{ address: 'lan3@example.test', error_text: 'mailbox full' }]));
    };
    const router = open();
    await compose('Nghỉ lễ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    const confirm = await screen.findByRole('button', { name: 'Xác nhận gửi' });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(calls('send')).toHaveLength(1);
    await act(async () => {
      release();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(router.state.location.search).toBe(`?announcement=${ID}`);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Đang gửi… Đã gửi 4/12')).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(1999)));
    expect(calls('GET status')).toHaveLength(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
    expect(calls('GET status')).toHaveLength(2);
    expect(screen.getByText('Đang gửi… Đã gửi 8/12')).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(screen.getByText('Đã gửi 11/12 alias.')).toBeTruthy();
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(within(rows[0]!).getByText('lan3@example.test')).toBeTruthy();
    expect(within(rows[0]!).getByText('mailbox full')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gửi lại cho các alias lỗi' })).toBeTruthy();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(calls('GET status')).toHaveLength(3);
  });

  it('SPEC-6/AC-96 xong 12/12 không lỗi: không bảng lỗi, không "Gửi lại cho các alias lỗi"; "Soạn thông báo mới" về soạn với hai ô trống', async () => {
    handlers['GET status'] = () => respond(200, status(12));
    const router = open(`/admin/announcements?announcement=${ID}`);
    expect(await screen.findByText('Đã gửi 12/12 alias.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gửi lại cho các alias lỗi' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Soạn thông báo mới' }));
    expect(subject().value).toBe('');
    expect(body().value).toBe('');
    expect(screen.queryByText('Đã gửi 12/12 alias.')).toBeNull();
    expect(router.state.location.search).toBe('');
  });

  it('SPEC-6/AC-97 ở kết quả AC-95, API trả n = 1: "Gửi lại cho các alias lỗi" hỏi N kèm retry_of, hộp thoại "Gửi Nghỉ lễ tới 1 alias?", xác nhận kèm retry_of rồi theo đợt mới', async () => {
    ask();
    handlers.send = () => respond(202, { announcement_id: ID });
    handlers['GET status'] = () => respond(200, status(11, [{ address: 'lan3@example.test', error_text: 'mailbox full' }]));
    const router = open();
    await compose('Nghỉ lễ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận gửi' }));
    const resend = await screen.findByRole('button', { name: 'Gửi lại cho các alias lỗi' });
    ask(1);
    fireEvent.click(resend);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Gửi Nghỉ lễ tới 1 alias?')).toBeTruthy();
    expect(bodyOf(calls('ask')[1]!)).toEqual({ subject: 'Nghỉ lễ', body: 'Văn phòng nghỉ ngày 2/9.', confirm: false, retry_of: ID });
    handlers.send = () => respond(202, { announcement_id: 'a2' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận gửi' }));
    await act(async () => void (await Promise.resolve()));
    expect(calls('send')).toHaveLength(2);
    expect(bodyOf(calls('send')[1]!)).toEqual({ subject: 'Nghỉ lễ', body: 'Văn phòng nghỉ ngày 2/9.', confirm: true, retry_of: ID });
    await vi.waitFor(() => expect(router.state.location.search).toBe('?announcement=a2'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('SPEC-6/AC-110 n = 12 rồi xác nhận bị 422 LINKED_MAILBOX_UNUSABLE: về soạn, giữ nội dung, câu UI-50 màu danger, không tiến độ', async () => {
    ask();
    handlers.send = () => respond(422, { code: 'LINKED_MAILBOX_UNUSABLE' });
    const router = open();
    await compose('Nghỉ lễ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Gửi Nghỉ lễ tới 12 alias?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận gửi' }));
    const line = await screen.findByText('Không gửi được thông báo: bạn chưa có hộp thư liên kết gửi được.');
    expect(line.className).toContain('announcements-error');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(subject().value).toBe('Nghỉ lễ');
    expect(body().value).toBe('Văn phòng nghỉ ngày 2/9.');
    expect(screen.queryByText(/Đang gửi/)).toBeNull();
    expect(router.state.location.search).toBe('');
    expect(calls('GET status')).toHaveLength(0);
  });

  it('SPEC-6/AC-98 bốn lần từ chối khi hỏi N: không hộp thoại, lần lượt bốn câu lỗi màu danger, giữ nội dung, 0 lời gọi gửi', async () => {
    const codes = ['ANNOUNCEMENT_SUBJECT_EMPTY', 'ANNOUNCEMENT_BODY_EMPTY', 'ANNOUNCEMENT_SUBJECT_LINE_BREAK', 'ANNOUNCEMENT_NO_RECIPIENTS'];
    let index = 0;
    handlers.ask = () => respond(400, { code: codes[index++] });
    open();
    await compose('   ', 'Văn phòng nghỉ ngày 2/9.');
    for (const message of ['Tiêu đề không được để trống.', 'Nội dung không được để trống.', 'Tiêu đề không được có xuống dòng.', 'Không có alias nào để gửi.']) {
      fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
      const line = await screen.findByText(message);
      expect(line.className).toContain('announcements-error');
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    expect(calls('ask')).toHaveLength(4);
    expect(bodyOf(calls('ask')[0]!).subject).toBe('   ');
    expect(subject().value).toBe('   ');
    expect(body().value).toBe('Văn phòng nghỉ ngày 2/9.');
    expect(calls('send')).toHaveLength(0);
  });

  it('SPEC-6/AC-99 xác nhận bị 409 ANNOUNCEMENT_IN_PROGRESS: về soạn, giữ nội dung, hiện câu UI-50', async () => {
    ask();
    handlers.send = () => respond(409, { code: 'ANNOUNCEMENT_IN_PROGRESS' });
    open();
    await compose('Nghỉ lễ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận gửi' }));
    expect(await screen.findByText('Bạn đang có một đợt thông báo đang gửi. Hãy đợi xong rồi gửi lại.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(subject().value).toBe('Nghỉ lễ');
    expect(body().value).toBe('Văn phòng nghỉ ngày 2/9.');
    expect(calls('GET status')).toHaveLength(0);
  });

  it('SPEC-6/AC-100 tiêu đề "Nghỉ\\tlễ": lời gọi mang tab nguyên văn, không báo lỗi', async () => {
    ask();
    open();
    await compose('Nghỉ\tlễ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    await screen.findByRole('dialog');
    expect(bodyOf(calls('ask')[0]!).subject).toBe('Nghỉ\tlễ');
    expect(document.querySelector('.announcements-error')).toBeNull();
  });

  it('SPEC-6/AC-106 tiếng Anh, server trả câu tiếng Việt: hộp thoại "Send Holiday to 12 aliases?"', async () => {
    preferencesStore.set({ lang: 'en' });
    ask();
    open();
    await screen.findByRole('textbox', { name: 'Subject' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Subject' }), { target: { value: ' Holiday ' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), { target: { value: 'Office closed.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Send Holiday to 12 aliases?')).toBeTruthy();
    expect(within(dialog).queryByText(/Gửi/)).toBeNull();
  });

  it('SPEC-6/AC-97 tải lại ?announcement= sau khi gửi: "Gửi lại cho các alias lỗi" vẫn hỏi N với tiêu đề, nội dung đã gửi kèm retry_of', async () => {
    ask();
    handlers.send = () => respond(202, { announcement_id: ID });
    handlers['GET status'] = () => respond(200, status(11, [{ address: 'lan3@example.test', error_text: 'mailbox full' }]));
    open();
    await compose('Nghỉ lễ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận gửi' }));
    await screen.findByRole('button', { name: 'Gửi lại cho các alias lỗi' });
    cleanup();
    open(`/admin/announcements?announcement=${ID}`);
    ask(1);
    fireEvent.click(await screen.findByRole('button', { name: 'Gửi lại cho các alias lỗi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Gửi Nghỉ lễ tới 1 alias?')).toBeTruthy();
    expect(bodyOf(calls('ask')[1]!)).toEqual({ subject: 'Nghỉ lễ', body: 'Văn phòng nghỉ ngày 2/9.', confirm: false, retry_of: ID });
  });

  it('SPEC-6/AC-113 tải lại ở ?announcement=a1 khi đang gửi: "Đang gửi… Đã gửi S/T" rồi kết quả và "Gửi lại cho các alias lỗi"', async () => {
    let polls = 0;
    handlers['GET status'] = () => {
      polls += 1;
      return respond(200, polls < 2 ? status(5) : status(11, [{ address: 'lan3@example.test', error_text: 'mailbox full' }]));
    };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    open(`/admin/announcements?announcement=${ID}`);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(screen.getByText('Đang gửi… Đã gửi 5/12')).toBeTruthy();
    expect(new URL(String(calls('GET status')[0]![0]), 'http://web.test').pathname).toBe(`/api/admin/announcements/${ID}`);
    await act(async () => void (await vi.advanceTimersByTimeAsync(2000)));
    expect(screen.getByText('Đã gửi 11/12 alias.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gửi lại cho các alias lỗi' })).toBeTruthy();
  });

  it('SPEC-6/AC-126 tiếng Việt, tiêu đề "  Nghỉ lễ ": hộp thoại hiện nguyên văn câu server trả', async () => {
    handlers.ask = () => respond(200, { n: 12, prompt: 'Gửi Nghỉ lễ tới 12 alias?' });
    open();
    await compose('  Nghỉ lễ ', 'Văn phòng nghỉ ngày 2/9.');
    fireEvent.click(screen.getByRole('button', { name: 'Gửi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Gửi Nghỉ lễ tới 12 alias?')).toBeTruthy();
    expect(bodyOf(calls('ask')[0]!).subject).toBe('  Nghỉ lễ ');
  });
});
