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

  it('SPEC-5/AC-131 thứ tự con của dòng: avatar, chấm chưa đọc, người gửi kèm số thư, tiêu đề kèm snippet, thời gian, nút icon', () => {
    const { container } = draw({ unread: true, messageCount: 3 });
    const order = Array.from(container.querySelector('li')!.children).map((el) => (el.matches('[role="img"]') ? 'dot' : el.matches('.thread-row-avatar') ? 'avatar' : (el.getAttribute('data-testid') ?? el.className)));
    expect(order).toEqual(['avatar', 'dot', 'senders', 'thread-row-line', 'time', 'thread-row-actions']);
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

  it('SPEC-5/AC-131 từ 768px thẻ cao 76px một dòng chữ; cột người gửi tối đa 40%; tiêu đề kèm snippet cắt bằng dấu ba chấm', () => {
    const wide = mediaBlock('min-width: 768px');
    expect(wide).toMatch(/\.thread-row\s*\{[^}]*height:\s*76px/);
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

  const stripped = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

  it('SPEC-5/AC-118 dòng đang chọn nền accent-soft và không còn vạch trái 3px (không inset box-shadow accent)', () => {
    const selected = rules(rowCss).filter((r) => r.selector.includes("[data-selected='true']"));
    expect(selected.some((r) => /background:\s*var\(--accent-soft\)/.test(r.body))).toBe(true);
    expect(selected.some((r) => /box-shadow:\s*inset/.test(r.body))).toBe(false);
  });

  it('SPEC-5/AC-170 mỗi dòng là thẻ riêng: nền surface, viền border, bo 16 (--radius-card), bóng --shadow-card; danh sách cách thẻ 6px', () => {
    const card = rules(stripped(rowCss)).find((r) => r.selector === '.thread-row' && r.body.includes('border-radius'))!.body;
    expect(card).toMatch(/background:\s*var\(--surface\)/);
    expect(card).toMatch(/border:\s*1px solid var\(--border\)/);
    expect(card).toMatch(/border-radius:\s*var\(--radius-card\)/);
    expect(card).toMatch(/box-shadow:\s*var\(--shadow-card\)/);
    expect(card).not.toMatch(/border-bottom/);
    const list = readFileSync(join(__dirname, 'thread-list.css'), 'utf8');
    expect(rules(stripped(list)).find((r) => r.selector === '.thread-list-rows')!.body).toMatch(/gap:\s*6px/);
  });

  it('SPEC-5/AC-170 avatar tròn 44px, chữ #2a2420, năm tông đúng màu; filter theo token (Sáng none, Tối saturate(0.6))', () => {
    const avatar = rules(stripped(rowCss)).find((r) => r.selector === '.thread-row-avatar' && r.body.includes('width'))!.body;
    expect(avatar).toMatch(/width:\s*44px/);
    expect(avatar).toMatch(/height:\s*44px/);
    expect(avatar).toMatch(/border-radius:\s*50%/);
    expect(avatar).toMatch(/color:\s*#2a2420/);
    ['#c98a6b', '#8da0b3', '#a596b8', '#c9ad7a', '#8fae9a'].forEach((hex, tone) =>
      expect(rules(rowCss).some((r) => r.selector.includes(`.thread-row-avatar[data-tone='${tone}']`) && r.body.includes(`background: ${hex}`))).toBe(true),
    );
    // Chế độ Tối (cả chọn Tối lẫn theo hệ thống) chỉ khai ở tokens.css (AC-65): avatar dùng token --avatar-filter, Sáng là none, Tối là saturate(0.6).
    expect(rowCss).toMatch(/\.thread-row-avatar\s*\{[^}]*filter:\s*var\(--avatar-filter\)/);
    const tokens = readFileSync(join(__dirname, '..', 'styles', 'tokens.css'), 'utf8');
    expect(tokens.match(/--avatar-filter:\s*none;/g)).toHaveLength(1);
    expect(tokens.match(/--avatar-filter:\s*saturate\(0\.6\);/g)).toHaveLength(2);
  });

  const avatarOf = (container: HTMLElement) => container.querySelector<HTMLElement>('.thread-row-avatar')!;
  const sender = (name: string, address?: string) => ({ name, isSelf: false, ...(address !== undefined && { address }) });

  it('SPEC-5/AC-170 avatar mang chữ cái Unicode đầu của tên người gửi đầu tiên, rồi của địa chỉ, rồi "?"; aria-hidden', () => {
    expect(avatarOf(draw({ senders: [sender('  Ánh Tuyết', 'x@e.test')] }).container).textContent).toBe('Á');
    expect(avatarOf(draw({ senders: [sender('123 !!', 'zed@e.test')] }).container).textContent).toBe('z');
    expect(avatarOf(draw({ senders: [sender('123', '456@789')] }).container).textContent).toBe('?');
    expect(avatarOf(draw({ senders: [] }).container).textContent).toBe('?');
    expect(avatarOf(draw({ senders: [sender('An')] }).container).getAttribute('aria-hidden')).toBe('true');
  });

  it('SPEC-5/AC-170 hai hội thoại cùng địa chỉ gửi, một viết hoa chữ đầu, một viết chữ nhỏ, luôn cùng một tông; tông nằm trong 0..4', () => {
    const upper = avatarOf(draw({ senders: [sender('An', 'An@example.test')] }).container).getAttribute('data-tone');
    cleanup();
    const lower = avatarOf(draw({ senders: [sender('An', 'an@example.test')] }).container).getAttribute('data-tone');
    expect(upper).toBe(lower);
    expect(['0', '1', '2', '3', '4']).toContain(upper);
    const tones = new Set<string>();
    for (let i = 0; i < 40; i += 1) {
      cleanup();
      tones.add(avatarOf(draw({ senders: [sender('n', `u${i}@example.test`)] }).container).getAttribute('data-tone')!);
    }
    expect(tones.size).toBeGreaterThan(1);
  });

  it('SPEC-5/AC-170 view Sent: avatar lấy địa chỉ người nhận đầu tiên (chữ cái và tông), không phải người gửi', () => {
    const sent = avatarOf(draw({ senders: [], recipients: ['Bob@E.test', 'c@e.test'] }, 'sent').container);
    expect(sent.textContent).toBe('B');
    cleanup();
    const same = avatarOf(draw({ senders: [], recipients: ['bob@e.test'] }, 'sent').container);
    expect(same.getAttribute('data-tone')).toBe(sent.getAttribute('data-tone'));
  });

  it('SPEC-5/AC-170 avatar đứng đầu thẻ, trước chấm chưa đọc (ASM-08)', () => {
    const li = draw({ unread: true }).container.querySelector('li')!;
    expect(li.firstElementChild!.classList.contains('thread-row-avatar')).toBe(true);
    expect(li.children[1]!.getAttribute('role')).toBe('img');
  });
});
