import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThreadRow } from './ThreadRow';
import type { ThreadRowData } from './thread-list-state';

const NOW = new Date('2026-10-27T10:00:00+07:00');
const base: ThreadRowData = {
  threadId: 't1',
  internalDate: Date.parse('2026-10-27T09:30:00+07:00'),
  subject: 'Tiêu đề',
  snippet: 'Nội dung',
  senders: [{ name: 'An', isSelf: false }],
  moreSenders: 0,
  messageCount: 1,
  unread: false,
};

const draw = (row: Partial<ThreadRowData>, view: 'inbox' | 'sent' = 'inbox') =>
  render(
    <MemoryRouter>
      <ul>
        <ThreadRow row={{ ...base, ...row }} view={view} now={NOW} timeZone="Asia/Ho_Chi_Minh" busy={false} onAction={vi.fn()} />
      </ul>
    </MemoryRouter>,
  );

// PLAN-6/TK-05, SPEC-5/R-03: dòng thư cắt một dòng và ghép tối đa ba tên người gửi rồi "+N".
describe('ThreadRow (PLAN-6/TK-05)', () => {
  afterEach(cleanup);

  it('SPEC-5/AC-11 tiêu đề 200 ký tự và snippet 300 ký tự nằm trong phần tử cắt một dòng; hiện tên 3 người gửi rồi "+2"', () => {
    const { container } = draw({
      subject: 'T'.repeat(200),
      snippet: 'S'.repeat(300),
      senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }],
      moreSenders: 2,
    });
    expect(container.querySelector('[data-testid="subject"]')!.textContent).toHaveLength(200);
    expect(container.querySelector('[data-testid="snippet"]')!.textContent).toHaveLength(300);
    expect(container.querySelector('[data-testid="subject"]')!.className).toContain('thread-row-subject');
    expect(container.querySelector('[data-testid="snippet"]')!.className).toContain('thread-row-snippet');
    expect(container.querySelector('[data-testid="senders"]')!.textContent).toBe('An, Bình, Chi +2');
  });

  it('SPEC-5/AC-17 đúng 3 người gửi thì không có "+N"; 4 người gửi (server trả 3 và moreSenders 1) thì hiện "+1"', () => {
    const three = draw({ senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }], moreSenders: 0 });
    expect(three.container.querySelector('[data-testid="senders"]')!.textContent).toBe('An, Bình, Chi');
    cleanup();
    const four = draw({ senders: [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }], moreSenders: 1 });
    expect(four.container.querySelector('[data-testid="senders"]')!.textContent).toBe('An, Bình, Chi +1');
  });

  it('SPEC-5/AC-11 hội thoại chưa đọc có dấu chưa đọc và dòng mang data-unread để tô đậm bằng CSS, không dùng style trực tiếp', () => {
    const { container } = draw({ unread: true });
    const li = container.querySelector('li')!;
    expect(li.getAttribute('data-unread')).toBe('true');
    expect(li.querySelector('[style]')).toBeNull();
    expect(li.querySelector('[role="img"]')).not.toBeNull();
  });

  // PLAN-6/TK-18, SRC-60#L23: tiêu đề đậm + " – " + snippet nhạt trên một dòng; nút xóa nằm trong vùng chỉ hiện khi rê chuột hay focus trong dòng.
  it('SPEC-5/AC-11 dòng chưa đọc có lớp đậm, tiêu đề và snippet 300 ký tự chung một dòng cắt bằng ellipsis', () => {
    const { container } = draw({ unread: true, subject: 'T'.repeat(200), snippet: 'S'.repeat(300) });
    const li = container.querySelector('li')!;
    expect(li.className).toContain('thread-row-unread');
    const line = li.querySelector('.thread-row-line')!;
    expect(line).not.toBeNull();
    expect(line.textContent).toBe(`${'T'.repeat(200)} – ${'S'.repeat(300)}`);
    expect(line.querySelector('[data-testid="subject"]')).not.toBeNull();
    expect(line.querySelector('[data-testid="snippet"]')).not.toBeNull();
    cleanup();
    expect(draw({ unread: false }).container.querySelector('li')!.className).not.toContain('thread-row-unread');
  });

  // PLAN-6/TK-11, SPEC-5/R-11 (0.5.0): bấm cả dòng mở hội thoại, tiêu đề không còn kiểu link.
  const routed = (onAction = vi.fn()) => {
    const router = createMemoryRouter(
      [
        { path: '/inbox', element: <ul><ThreadRow row={{ ...base, threadId: 'T9', subject: 'Re: Kiem tra thu den', senders: [{ name: 'Hoa', isSelf: false }], snippet: 'reply reply' }} view="inbox" now={NOW} timeZone="Asia/Ho_Chi_Minh" busy={false} onAction={onAction} /></ul> },
        { path: '/mail/thread/:id', element: <p>hội thoại</p> },
      ],
      { initialEntries: ['/inbox'] },
    );
    render(<RouterProvider router={router} />);
    return router;
  };

  it('SPEC-5/AC-28 bấm vào người gửi, snippet hay thời gian của dòng đều mở hội thoại của dòng đó', () => {
    for (const testId of ['senders', 'snippet', 'time']) {
      const router = routed();
      fireEvent.click(screen.getByTestId(testId));
      expect(router.state.location.pathname).toBe('/mail/thread/T9');
      cleanup();
    }
  });

  it('SPEC-5/AC-29 bấm "Chuyển vào Trash" trên dòng không mở hội thoại', () => {
    const onAction = vi.fn();
    const router = routed(onAction);
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển vào Trash' }));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe('/inbox');
  });

  it('SPEC-5/AC-30 tiêu đề không phải link; dòng nhận tiêu điểm và Enter mở hội thoại', () => {
    const router = routed();
    const subject = screen.getByTestId('subject');
    expect(subject.querySelector('a')).toBeNull();
    const row = subject.closest('li') as HTMLElement;
    expect(row.tabIndex).toBe(0);
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(router.state.location.pathname).toBe('/mail/thread/T9');
  });

  // PLAN-6/TK-14, SPEC-5/R-15 (0.7.0): nút trên dòng thư là nút icon.
  it('SPEC-5/AC-41 dòng ở Inbox có nút icon tên "Chuyển vào Trash"; ở Spam hai nút "Not spam" và "Chuyển vào Trash"; không có chữ hiển thị; bấm vẫn gọi thao tác và không mở hội thoại', () => {
    const onAction = vi.fn();
    const router = routed(onAction);
    const trash = screen.getByRole('button', { name: 'Chuyển vào Trash' });
    expect(trash.textContent?.trim()).toBe('');
    expect(trash.querySelector('svg')).not.toBeNull();
    fireEvent.click(trash);
    expect(onAction).toHaveBeenCalledWith('trash', 'T9');
    expect(router.state.location.pathname).toBe('/inbox');
    cleanup();
    render(
      <MemoryRouter>
        <ul>
          <ThreadRow row={base} view="spam" now={NOW} timeZone="Asia/Ho_Chi_Minh" busy={false} onAction={vi.fn()} />
        </ul>
      </MemoryRouter>,
    );
    const names = screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(['Not spam', 'Chuyển vào Trash']);
  });

  // PLAN-6/TK-34, SPEC-5/R-03 (SRC-151#L27, SRC-152#L27): thứ tự phần tử trong dòng và số thư trong cột người gửi.
  const sendersOf = (container: HTMLElement) => container.querySelector('[data-testid="senders"]') as HTMLElement;
  const three = [{ name: 'An', isSelf: false }, { name: 'Bình', isSelf: false }, { name: 'Chi', isSelf: false }];

  it('SPEC-5/AC-131 thứ tự con của dòng: chấm chưa đọc, người gửi kèm số thư, tiêu đề kèm snippet, thời gian, nút icon', () => {
    const { container } = draw({ unread: true, messageCount: 3 });
    const order = Array.from(container.querySelector('li')!.children).map((el) => (el.matches('[role="img"]') ? 'dot' : (el.getAttribute('data-testid') ?? el.className)));
    expect(order).toEqual(['dot', 'senders', 'thread-row-line', 'time', 'thread-row-actions']);
    expect(sendersOf(container).textContent).toBe('An (3)');
  });

  it('SPEC-5/AC-154 số thư "(5)" nằm trong cột người gửi ngay sau tên; chỉ khi hội thoại từ 2 thư; chấm chỉ ở thư chưa đọc', () => {
    const unread5 = draw({ unread: true, messageCount: 5 });
    expect(sendersOf(unread5.container).textContent).toBe('An (5)');
    const count = sendersOf(unread5.container).querySelector('.thread-row-count')!;
    expect(count.textContent?.trim()).toBe('(5)');
    expect(sendersOf(unread5.container).lastElementChild).toBe(count);
    expect(unread5.container.querySelector('[role="img"]')).not.toBeNull();
    cleanup();
    const read5 = draw({ unread: false, messageCount: 5, senders: [{ name: 'Binh', isSelf: false }] });
    expect(sendersOf(read5.container).textContent).toBe('Binh (5)');
    expect(read5.container.querySelector('[role="img"]')).toBeNull();
    cleanup();
    const unread1 = draw({ unread: true, messageCount: 1 });
    expect(sendersOf(unread1.container).textContent).toBe('An');
    expect(unread1.container.querySelector('.thread-row-count')).toBeNull();
    expect(unread1.container.querySelector('[role="img"]')).not.toBeNull();
  });

  it('SPEC-5/AC-166 mỗi tên là một phần tử riêng để bị cắt riêng; "+1" rồi "(5)" là hai phần tử không bị cắt, theo đúng thứ tự tên, "+1", "(5)"', () => {
    const { container } = draw({ senders: three, moreSenders: 1, messageCount: 5 });
    const parts = Array.from(sendersOf(container).children).filter((el) => !el.classList.contains('thread-row-sep')).map((el) => `${el.className}:${el.textContent?.trim()}`);
    expect(parts).toEqual(['thread-row-name:An', 'thread-row-name:Bình', 'thread-row-name:Chi', 'thread-row-more:+1', 'thread-row-count:(5)']);
    expect(sendersOf(container).textContent).toBe('An, Bình, Chi +1 (5)');
  });

  it('SPEC-5/AC-169 Sent hiện "To:" rồi tên người nhận, mỗi tên là một phần tử riêng; "To:" không bị cắt', () => {
    const { container } = draw({ senders: [], recipients: ['Hoa', 'Lan'], moreRecipients: 1, messageCount: 2 }, 'sent');
    expect(sendersOf(container).textContent).toBe('To: Hoa, Lan +1 (2)');
    expect(sendersOf(container).querySelector('.thread-row-to')!.textContent?.trim()).toBe('To:');
    expect(Array.from(sendersOf(container).querySelectorAll('.thread-row-name')).map((el) => el.textContent)).toEqual(['Hoa', 'Lan']);
  });

  // jsdom không có CSS nên các quy tắc bố cục đọc từ tệp css (đo thật ở e2e/mail-ui.spec.ts).
  const rowCss = readFileSync(join(__dirname, 'thread-row.css'), 'utf8');
  const mediaBlock = (query: string) => rowCss.match(new RegExp(`@media \\(${query}\\)\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
  const rules = (css: string) => Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => ({ selector: m[1]!.trim(), body: m[2]! }));

  it('SPEC-5/AC-131 từ 768px dòng cao --row-height-thread (40px) một dòng chữ; cột người gửi tối đa 40%; tiêu đề kèm snippet cắt bằng dấu ba chấm', () => {
    const wide = mediaBlock('min-width: 768px');
    expect(wide).toMatch(/\.thread-row\s*\{[^}]*height:\s*var\(--row-height-thread\)/);
    expect(wide).toMatch(/\.thread-row-senders-parts\s*\{[^}]*max-width:\s*40%/);
    expect(rules(rowCss).find((r) => r.selector.includes('.thread-row-line'))!.body).toMatch(/text-overflow:\s*ellipsis/);
  });

  it('SPEC-5/AC-132 dưới 768px dòng tự giãn hai dòng chữ (lưới hai hàng: chấm, người gửi, thời gian rồi tiêu đề kèm snippet), không cố định chiều cao', () => {
    const narrow = mediaBlock('max-width: 767\\.98px');
    expect(narrow).toMatch(/grid-template-areas:[^;]*dot senders time actions[^;]*line line/);
    expect(narrow).not.toMatch(/\.thread-row\s*\{[^}]*[^-]height:\s*var\(--row-height-thread\)/);
  });

  it('SPEC-5/AC-143 dưới 768px nút icon của dòng có vùng chạm tối thiểu 44x44px', () => {
    const narrow = mediaBlock('max-width: 767\\.98px');
    expect(narrow).toMatch(/\.thread-row \.thread-row-action\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/);
  });

  it('SPEC-5/AC-13 trong thread-row.css màu nhấn chỉ dùng cho chấm và chữ đậm của thư chưa đọc, dòng đang chọn và viền focus', () => {
    const allowed = [/\.thread-row-dot/, /\[data-unread='true'\]/, /\[data-selected='true'\]/, /:focus-visible/];
    const offenders = rules(rowCss).filter((r) => /var\(--accent\)/.test(r.body) && !allowed.some((re) => re.test(r.selector)));
    expect(offenders.map((r) => r.selector)).toEqual([]);
    expect(rowCss).toMatch(/\[data-unread='true'\][^{]*\{[^}]*color:\s*var\(--accent\)/);
  });

  // conversation.css (TK-36 sở hữu) còn một bản sao cùng giá trị của quy tắc này từ TK-39; việc xóa nó do điều phối làm khi gộp (CC01 chặn sửa ngoài Files).
  it('SPEC-5/AC-118 kiểu dòng đang chọn (nền accent-soft, vạch trái inset 3px accent) được định nghĩa ở thread-row.css', () => {
    expect(rules(rowCss).some((r) => r.selector.includes("[data-selected='true']") && /background:\s*var\(--accent-soft\)/.test(r.body) && /box-shadow:\s*inset 3px 0 0 var\(--accent\)/.test(r.body))).toBe(true);
  });
});
