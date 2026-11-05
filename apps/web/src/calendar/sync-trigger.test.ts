import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from '../mail/company-config';
import { CalendarScreen, calendarStrings } from './CalendarScreen';
import { syncStrings } from './sync-trigger';

import eventsFixture from '../../../../fixtures/calendar-events.response.json';
import syncRequest from '../../../../fixtures/calendar-sync.request.json';
import syncFixture from '../../../../fixtures/calendar-sync.response.json';

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const NOW = new Date('2026-11-12T09:30:00+07:00');

describe('Đồng bộ lời mời trên màn hình lịch', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const urls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://web.test'));
  const syncCalls = () => fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://web.test').pathname === '/api/calendar/sync');
  let syncHandler: () => Promise<Response> = async () => json(syncFixture.status, syncFixture.body);

  const open = (path: string) =>
    render(
      createElement(
        MemoryRouter,
        { initialEntries: [path] },
        createElement(Routes, null, createElement(Route, { path: '/calendar', element: createElement(CalendarScreen, { now: () => NOW }) })),
      ),
    );
  const setVisibility = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    fetchMock.mockReset();
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
    syncHandler = async () => json(syncFixture.status, syncFixture.body);
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      if (url.pathname === '/api/calendar/sync') return syncHandler();
      return json(200, eventsFixture.body);
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('SPEC-8/AC-55: đang ở tuần hiện tại, chuyển sang tuần sau thì không lượt đồng bộ nào chạy', async () => {
    open('/calendar?date=2026-11-12');
    await screen.findByText(/Đã đồng bộ 09:30/);
    expect(syncCalls()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: calendarStrings.next }));
    await screen.findByRole('heading', { name: '16/11/2026 – 22/11/2026' });
    await waitFor(() => expect(urls().some((url) => url.searchParams.get('from') === '2026-11-16')).toBe(true));
    expect(syncCalls()).toHaveLength(1);
  });

  it('SPEC-8/AC-56: mở lịch đồng thời tab hiện lại thì chỉ một lượt đồng bộ chạy; dòng tóm tắt "Đã đồng bộ HH:mm"', async () => {
    let release: () => void = () => {};
    syncHandler = () => new Promise((resolve) => (release = () => resolve(json(syncFixture.status, syncFixture.body))));
    open('/calendar?date=2026-11-12');
    await waitFor(() => expect(syncCalls()).toHaveLength(1));
    act(() => setVisibility('visible'));
    act(() => release());
    expect(await screen.findByText(/Đã đồng bộ 09:30/)).toBeTruthy();
    expect(syncCalls()).toHaveLength(1);
    const [, init] = syncCalls()[0];
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(syncRequest.body);
  });

  it('SPEC-8/AC-28: 1 lời mời từ Spam thì tóm tắt ghi "1 từ Spam" kèm nhắc xem thư mục Spam', async () => {
    open('/calendar?date=2026-11-12');
    const summary = await screen.findByText(/Đã đồng bộ 09:30/);
    expect(summary.textContent).toBe('Đã đồng bộ 09:30: 1 mới, 0 câu trả lời cập nhật, 0 đã hủy, 0 lỗi, 1 từ Spam');
    expect(screen.getByText(syncStrings.spamPrompt)).toBeTruthy();
  });

  it('SPEC-8/AC-88: lượt đồng bộ chạy xong thì dòng tóm tắt kèm câu báo lời mời vừa tới có thể vài phút sau mới hiện', async () => {
    open('/calendar?date=2026-11-12');
    await screen.findByText(/Đã đồng bộ 09:30/);
    expect(screen.getByText(syncStrings.indexLag)).toBeTruthy();
  });

  it('SPEC-8/R-19: bấm Làm mới và tab hiện lại đều chạy một lượt đồng bộ; 409 bị bỏ qua', async () => {
    open('/calendar?date=2026-11-12');
    await screen.findByText(/Đã đồng bộ 09:30/);
    fireEvent.click(screen.getByRole('button', { name: syncStrings.refresh }));
    await waitFor(() => expect(syncCalls()).toHaveLength(2));
    syncHandler = async () => json(409, { code: 'CALENDAR_SYNC_RUNNING' });
    act(() => setVisibility('hidden'));
    expect(syncCalls()).toHaveLength(2);
    act(() => setVisibility('visible'));
    await waitFor(() => expect(syncCalls()).toHaveLength(3));
    expect(screen.getByText(/Đã đồng bộ 09:30/)).toBeTruthy();
    expect(screen.queryByText(syncStrings.failed)).toBeNull();
  });

  it('SPEC-8/R-19: đồng bộ lỗi thì báo chưa đồng bộ được, lịch vẫn hiện', async () => {
    syncHandler = async () => json(503, { code: 'GOOGLE_UNAVAILABLE' });
    open('/calendar?date=2026-11-12');
    expect(await screen.findByText(syncStrings.failed)).toBeTruthy();
    expect(screen.getByText('Họp kế hoạch')).toBeTruthy();
  });
});
