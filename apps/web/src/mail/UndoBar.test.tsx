import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strings } from '../i18n/vi';
import { resetCompanyTimezone } from './company-config';
import { ThreadListScreen } from './ThreadListScreen';
import type { MailView } from './view-route';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const row = (threadId: string) => ({
  threadId,
  internalDate: Date.parse('2026-10-27T09:30:00+07:00'),
  subject: `Tiêu đề ${threadId}`,
  snippet: `Nội dung ${threadId}`,
  senders: [{ name: 'X', isSelf: false }],
  moreSenders: 0,
  messageCount: 1,
  unread: false,
});

const NOW = new Date('2026-10-27T10:00:00+07:00');
const a = strings.mailActions;

// Chuyển view bằng nút, như người dùng bấm tab: ThreadListScreen có key theo view nên màn hình cũ bị gỡ (route thật làm giống vậy).
function Harness() {
  const [view, setView] = useState<MailView>('inbox');
  return (
    <MemoryRouter>
      <button type="button" onClick={() => setView('sent')}>
        mở-sent
      </button>
      <ThreadListScreen key={view} view={view} now={() => NOW} />
    </MemoryRouter>
  );
}

describe('SPEC-3/AC-103: Undo sau khi xóa', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let calls: string[];
  const rowOf = (subject: string) => screen.getByText(subject).closest('li') as HTMLElement;

  beforeEach(() => {
    calls = [];
    resetCompanyTimezone();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      if (url.pathname === '/api/mail/threads') return json(200, { threads: ['H1', 'H2', 'H3', 'H4'].map(row), nextCursor: null });
      if (url.pathname.endsWith('/trash')) return json(200, { undoToken: `tok-${url.pathname.split('/')[4]}` });
      return json(204);
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Tải danh sách bằng timer thật (waitFor cần), rồi đổi sang timer giả trước khi bấm Xóa để hạn Undo chạy theo đồng hồ giả.
  const openAndFakeClock = async () => {
    render(<Harness />);
    await screen.findByText('Tiêu đề H1');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  };
  const remove = async (thread: string) => {
    fireEvent.click(within(rowOf(`Tiêu đề ${thread}`)).getByRole('button', { name: a.delete }));
    await act(async () => {});
  };
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it('SPEC-3/AC-103: xóa H1 hiện Undo ngay; bấm Undo ở đúng giây thứ 10 đưa H1 về danh sách', async () => {
    await openAndFakeClock();
    await remove('H1');
    expect(screen.queryByText('Tiêu đề H1')).toBeNull();
    expect(screen.getByText(a.movedToTrash)).toBeTruthy();
    await wait(10_000);
    fireEvent.click(screen.getByRole('button', { name: a.undo }));
    await act(async () => {});
    expect(calls).toContain('POST /api/mail/undo/tok-H1');
    expect(screen.getByText('Tiêu đề H1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: a.undo })).toBeNull();
  });

  it('SPEC-3/AC-103: xóa H2 rồi tải lại trang ở giây thứ 2: không còn Undo (token chỉ ở bộ nhớ trang)', async () => {
    await openAndFakeClock();
    await remove('H2');
    await wait(2_000);
    expect(screen.getByRole('button', { name: a.undo })).toBeTruthy();
    cleanup(); // tải lại trang: mọi state trong bộ nhớ mất
    vi.useRealTimers();
    render(<Harness />);
    await screen.findByText('Tiêu đề H1');
    expect(screen.queryByRole('button', { name: a.undo })).toBeNull();
    expect(calls.filter((c) => c.includes('/undo/'))).toEqual([]);
  });

  it('SPEC-3/AC-103: xóa H3 rồi mở Sent ở giây thứ 2: Undo không còn', async () => {
    await openAndFakeClock();
    await remove('H3');
    await wait(2_000);
    expect(screen.getByRole('button', { name: a.undo })).toBeTruthy();
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'mở-sent' }));
    await screen.findByText('Tiêu đề H1');
    expect(screen.queryByRole('button', { name: a.undo })).toBeNull();
  });

  it('SPEC-3/AC-103: xóa H4 rồi chờ 11 giây: Undo biến mất, không thông báo gì thêm', async () => {
    await openAndFakeClock();
    await remove('H4');
    await wait(11_000);
    expect(screen.queryByRole('button', { name: a.undo })).toBeNull();
    expect(screen.queryByText(a.movedToTrash)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(calls.filter((c) => c.includes('/undo/'))).toEqual([]);
  });

  it('SPEC-3/AC-103: Undo bị 410 (hết hạn ở server) thì chỉ ẩn thanh, không báo lỗi', async () => {
    await openAndFakeClock();
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname.endsWith('/trash')) return json(200, { undoToken: 't' });
      return json(410);
    });
    await remove('H1');
    fireEvent.click(screen.getByRole('button', { name: a.undo }));
    await act(async () => {});
    expect(screen.queryByRole('button', { name: a.undo })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-3/AC-103: xóa bị 409 thì giữ dòng và hiện thông báo', async () => {
    await openAndFakeClock();
    fetchMock.mockImplementation(async () => json(409));
    await remove('H1');
    expect(screen.getByText('Tiêu đề H1')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(a.errors.conflict);
  });
});
