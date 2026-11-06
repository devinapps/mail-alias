import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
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
});
