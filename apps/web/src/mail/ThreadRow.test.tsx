import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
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
});
