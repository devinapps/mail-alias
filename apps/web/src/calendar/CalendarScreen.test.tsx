import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ESLint } from 'eslint';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from '../mail/company-config';
import { CalendarScreen, calendarStrings } from './CalendarScreen';

import emptyFixture from '../../../../fixtures/calendar-events.empty.response.json';
import eventsFixture from '../../../../fixtures/calendar-events.response.json';
import detailFixture from '../../../../fixtures/calendar-event-detail.response.json';
const baseEvent = eventsFixture.body.events[0];
// Sự kiện thêm cho AC-70/72/73 dựng theo đúng hình dạng phần tử của fixture.
const derived = (id: string, title: string, start: string, end: string) => ({ ...baseEvent, id, title, start, end, hasMeet: false });

const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// 09:30 ngày 5/11/2026 giờ công ty (UTC+7); thiết bị đặt UTC (02:30).
const NOW = new Date('2026-11-05T09:30:00+07:00');

// jsdom không dàn trang: lưới giờ cao 20px mỗi 30 phút, mỗi cột ngày rộng 100px, để FullCalendar đặt sự kiện và nhận bấm ô.
const SLOT = 20;
function rectOf(el: Element) {
  const time = el.matches('tr') ? (el.querySelector('td[data-time]')?.getAttribute('data-time') ?? null) : el.getAttribute('data-time');
  if (time !== null && el.matches('td, tr')) {
    const [h, m] = time.split(':').map(Number);
    const top = ((h * 60 + m) / 30) * SLOT;
    return { left: 0, top, width: 1000, height: SLOT };
  }
  if (el.matches('td[data-date], th[data-date]')) {
    const left = [...el.parentElement!.children].indexOf(el) * 100;
    return { left, top: 0, width: 100, height: 48 * SLOT };
  }
  return { left: 0, top: 0, width: 1000, height: 48 * SLOT };
}
const layout = {
  getBoundingClientRect(this: Element) {
    const { left, top, width, height } = rectOf(this);
    return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON() {} };
  },
};
const timeTop = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return ((h * 60 + m) / 30) * SLOT;
};

type Handler = (url: URL) => Response | Promise<Response>;

describe('CalendarScreen', () => {
  const originalTz = process.env.TZ;
  const fetchMock = vi.fn<typeof fetch>();
  const eventCalls = () => fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://web.test')).filter((url) => url.pathname === '/api/calendar/events');
  const serve = (handler: Handler) =>
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      return handler(url);
    });

  let location = '';
  function LocationProbe() {
    const loc = useLocation();
    location = `${loc.pathname}${loc.search}`;
    return null;
  }
  const open = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <LocationProbe />
        <Routes>
          <Route path="/calendar" element={<CalendarScreen now={() => NOW} />} />
        </Routes>
      </MemoryRouter>,
    );
  const search = () => new URLSearchParams(location.split('?')[1] ?? '');
  const headers = () => [...document.querySelectorAll('th.fc-col-header-cell')].map((th) => th.textContent);
  const column = (date: string) => document.querySelector(`td.fc-timegrid-col[data-date="${date}"]`) as HTMLElement;
  const harnessOf = (title: string) => screen.getByText(title).closest('.fc-timegrid-event-harness') as HTMLElement;
  const clickSlot = (date: string, time: string) => {
    const col = column(date);
    const point = { clientX: rectOf(col).left + 50, clientY: timeTop(time) + 5, button: 0 };
    (document as unknown as { elementFromPoint: () => Element }).elementFromPoint = () => col;
    fireEvent.mouseDown(col, point);
    fireEvent.mouseUp(document, point);
  };

  beforeEach(() => {
    process.env.TZ = 'UTC';
    fetchMock.mockReset();
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(layout.getBoundingClientRect);
    for (const [name, size] of [['offsetWidth', 1000], ['clientWidth', 1000], ['offsetHeight', 48 * SLOT], ['clientHeight', 48 * SLOT]] as const)
      vi.spyOn(HTMLElement.prototype, name, 'get').mockReturnValue(size);
    location = '';
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('SPEC-8/AC-67: Chủ nhật 8/11/2026, tuần hiện từ thứ Hai 2/11/2026 tới Chủ nhật 8/11/2026', async () => {
    serve(() => json(200, emptyFixture.body));
    open('/calendar?date=2026-11-08');
    expect(await screen.findByRole('heading', { name: '2/11/2026 – 8/11/2026' })).toBeTruthy();
    expect(headers()).toEqual(['T2 2/11', 'T3 3/11', 'T4 4/11', 'T5 5/11', 'T6 6/11', 'T7 7/11', 'CN 8/11']);
    await waitFor(() => expect(eventCalls().map((url) => [url.searchParams.get('from'), url.searchParams.get('to')])).toEqual([['2026-11-02', '2026-11-08']]));
  });

  it('SPEC-8/AC-68: đang ở tuần khác, bấm Hôm nay hiện tuần hiện tại, vạch giờ ở 09:30 giờ công ty', async () => {
    serve(() => json(200, emptyFixture.body));
    open('/calendar?date=2026-11-19');
    await screen.findByRole('heading', { name: '16/11/2026 – 22/11/2026' });
    fireEvent.click(screen.getByRole('button', { name: calendarStrings.today }));
    expect(await screen.findByRole('heading', { name: '2/11/2026 – 8/11/2026' })).toBeTruthy();
    expect(column('2026-11-05').classList.contains('fc-day-today')).toBe(true);
    await waitFor(() => {
      const line = column('2026-11-05').querySelector('.fc-timegrid-now-indicator-line') as HTMLElement;
      expect(line.style.top).toBe(`${timeTop('09:30')}px`);
    });
  });

  it('SPEC-8/AC-18: hủy từ chi tiết thì sự kiện biến khỏi lưới và chi tiết đóng', async () => {
    let cancelled = false;
    serve((url) => {
      if (url.pathname === '/api/calendar/events') return json(200, cancelled ? emptyFixture.body : eventsFixture.body);
      if (url.pathname === '/api/calendar/events/evt_9f2c') {
        if (fetchMock.mock.calls.at(-1)?.[1]?.method === 'DELETE') {
          cancelled = true;
          return json(200, { outcome: 'sent' });
        }
        return json(200, detailFixture.body);
      }
      return json(409, { code: 'SYNC_IN_PROGRESS' });
    });
    open('/calendar?date=2026-11-12&event=evt_9f2c');
    expect(await screen.findAllByText('Họp kế hoạch')).not.toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy sự kiện' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận hủy' }));
    await waitFor(() => expect(screen.queryByText('Họp kế hoạch')).toBeNull());
    expect(search().get('event')).toBeNull();
  });

  it('SPEC-8/AC-69: bấm ô trống 14:00 trên lưới tuần mở form tạo với start 14:00', async () => {
    serve(() => json(200, eventsFixture.body));
    open('/calendar?date=2026-11-12');
    await screen.findByText('Họp kế hoạch');
    clickSlot('2026-11-12', '14:00');
    await waitFor(() => expect(search().get('new')).toBe('2026-11-12T14:00'));
    const dialog = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    expect(within(dialog).getByLabelText('Bắt đầu')).toHaveProperty('value', '2026-11-12T14:00');
  });

  it('SPEC-8/AC-69: bấm "Tạo sự kiện" ở thanh bên mở hộp thoại "Sự kiện mới" với start là giờ tròn kế tiếp (10:00)', async () => {
    serve(() => json(200, eventsFixture.body));
    open('/calendar');
    await screen.findByRole('button', { name: 'Hôm nay' });
    const appNav = screen.getByRole('navigation', { name: 'Ứng dụng' });
    expect(within(appNav).getByRole('link', { name: 'Lịch' }).getAttribute('aria-current')).toBe('page');
    // SPEC-5/R-17: nút Tạo sự kiện ở cột menu của Lịch.
    const create = within(screen.getByRole('navigation', { name: calendarStrings.title })).getByRole('button', { name: 'Tạo sự kiện' });
    fireEvent.click(create);
    const dialog = await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    expect(within(dialog).getByLabelText('Bắt đầu')).toHaveProperty('value', '2026-11-05T10:00');
  });

  it('SPEC-5/AC-49 Lịch: cột menu chỉ có nút "Tạo sự kiện"; thanh trên không có ô tìm (SPEC-5/AC-53)', async () => {
    serve(() => json(200, eventsFixture.body));
    open('/calendar');
    await screen.findByRole('button', { name: 'Hôm nay' });
    const menu = screen.getByRole('navigation', { name: calendarStrings.title });
    expect(within(menu).getAllByRole('button').map((b) => b.textContent)).toEqual(['Tạo sự kiện']);
    expect(within(menu).queryAllByRole('link')).toHaveLength(0);
    expect(document.querySelector('header.session-bar')).not.toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  // Bề rộng: jsdom không có CSS; AppShell đọc matchMedia('(min-width: 768px)').
  const setWidth = (width: number) =>
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= 768, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

  it('SPEC-5/AC-123 Lịch 375: không hàng chọn view; nút "Tạo sự kiện" tròn nổi; bấm thì mở form "Sự kiện mới"', async () => {
    setWidth(375);
    serve(() => json(200, eventsFixture.body));
    open('/calendar');
    await screen.findByRole('button', { name: 'Hôm nay' });
    expect(document.querySelector('.view-row')).toBeNull();
    expect(document.querySelector('.app-shell-menu')).toBeNull();
    const fab = screen.getByRole('button', { name: 'Tạo sự kiện' });
    expect(fab.classList.contains('floating-action')).toBe(true);
    fireEvent.click(fab);
    expect(await screen.findByRole('dialog', { name: 'Sự kiện mới' })).toBeTruthy();
  });

  it('SPEC-5/AC-53 Lịch: không ô tìm và không icon tìm ở 1280 và 375', async () => {
    serve(() => json(200, eventsFixture.body));
    for (const width of [1280, 375]) {
      setWidth(width);
      const view = open('/calendar');
      await screen.findByRole('button', { name: 'Hôm nay' });
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Tìm kiếm' })).toBeNull();
      view.unmount();
    }
  });

  it('SPEC-5/AC-147 Lịch 375: form "Sự kiện mới" mở thì thanh dưới và nút nổi không hiện', async () => {
    setWidth(375);
    serve(() => json(200, eventsFixture.body));
    open('/calendar');
    await screen.findByRole('button', { name: 'Hôm nay' });
    expect(document.querySelector('.app-bottom-nav')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo sự kiện' }));
    await screen.findByRole('dialog', { name: 'Sự kiện mới' });
    expect(document.querySelector('.app-bottom-nav')).toBeNull();
    expect(document.querySelector('.floating-action')).toBeNull();
  });

  it('SPEC-5/AC-155 Lịch: 767 là bố cục 375 (thanh dưới, nút nổi, không sidebar, không ☰); 768 là bố cục 1280 (☰, sidebar, không thanh dưới)', async () => {
    serve(() => json(200, eventsFixture.body));
    setWidth(767);
    const narrow = open('/calendar');
    await screen.findByRole('button', { name: 'Hôm nay' });
    expect(document.querySelector('.app-bottom-nav')).not.toBeNull();
    expect(document.querySelector('.floating-action')).not.toBeNull();
    expect(screen.queryByRole('button', { name: '☰' })).toBeNull();
    expect(document.querySelector('.app-shell-menu')).toBeNull();
    narrow.unmount();
    setWidth(768);
    open('/calendar');
    await screen.findByRole('button', { name: 'Hôm nay' });
    expect(document.querySelector('.app-bottom-nav')).toBeNull();
    expect(document.querySelector('.floating-action')).toBeNull();
    expect(screen.getByRole('button', { name: '☰' })).toBeTruthy();
    expect(document.querySelector('.app-shell-menu')).not.toBeNull();
  });

  it('SPEC-8/AC-70: 10:00–11:00 và 10:30–11:30 mỗi cái nửa cột; 14:00–15:00 rộng cả cột', async () => {
    serve(() =>
      json(200, {
        ...eventsFixture.body,
        events: [
          derived('e1', 'Họp A', '2026-11-12T10:00:00+07:00', '2026-11-12T11:00:00+07:00'),
          derived('e2', 'Họp B', '2026-11-12T10:30:00+07:00', '2026-11-12T11:30:00+07:00'),
          derived('e3', 'Họp C', '2026-11-12T14:00:00+07:00', '2026-11-12T15:00:00+07:00'),
        ],
      }),
    );
    open('/calendar?date=2026-11-12');
    await screen.findByText('Họp C');
    const style = (title: string) => [harnessOf(title).style.left, harnessOf(title).style.right];
    expect(style('Họp A')).toEqual(['0%', '50%']);
    expect(style('Họp B')).toEqual(['50%', '0%']);
    expect(style('Họp C')).toEqual(['0%', '0%']);
    expect(harnessOf('Họp A').style.top).toBe(`${timeTop('10:00')}px`);
  });

  it('SPEC-8/AC-71: bấm sự kiện 15 phút mở chi tiết sự kiện', async () => {
    serve(() => json(200, { ...eventsFixture.body, events: [derived('evt_15', 'Gọi nhanh', '2026-11-12T09:00:00+07:00', '2026-11-12T09:15:00+07:00')] }));
    open('/calendar?date=2026-11-12');
    const title = await screen.findByText('Gọi nhanh');
    const harness = harnessOf('Gọi nhanh');
    // Chiều cao tối thiểu để bấm được: 15 phút chỉ 10px trên lưới, sự kiện vẫn cao 24px.
    expect(-parseFloat(harness.style.bottom) - parseFloat(harness.style.top)).toBe(24);
    fireEvent.click(title);
    await waitFor(() => expect(search().get('event')).toBe('evt_15'));
    expect(await screen.findByRole('dialog', { name: 'Chi tiết sự kiện' })).toBeTruthy();
  });

  it('SPEC-8/AC-72: sự kiện 22:00 tới 01:00 hôm sau hiện ở cả hai ngày', async () => {
    serve(() => json(200, { ...eventsFixture.body, events: [derived('night', 'Họp đêm', '2026-11-12T22:00:00+07:00', '2026-11-13T01:00:00+07:00')] }));
    open('/calendar?date=2026-11-12');
    await screen.findAllByText('Họp đêm');
    expect(within(column('2026-11-12')).getByText('Họp đêm')).toBeTruthy();
    expect(within(column('2026-11-13')).getByText('Họp đêm')).toBeTruthy();
  });

  it('SPEC-8/AC-73: ngày có 6 sự kiện, ô tháng hiện 3 và "+3 more"; bấm ngày mở view ngày đó', async () => {
    const six = Array.from({ length: 6 }, (_, i) => derived(`m${i + 1}`, `Sự kiện ${i + 1}`, `2026-11-12T0${i + 1}:00:00+07:00`, `2026-11-12T0${i + 1}:30:00+07:00`));
    serve(() => json(200, { ...eventsFixture.body, events: six }));
    open('/calendar?view=month&date=2026-11-12');
    const cell = (await screen.findByText('+3 more')).closest('td[data-date]') as HTMLElement;
    expect(cell.getAttribute('data-date')).toBe('2026-11-12');
    const visible = within(cell)
      .getAllByText(/^Sự kiện \d$/)
      .filter((el) => (el.closest('.fc-daygrid-event-harness') as HTMLElement).style.visibility !== 'hidden');
    expect(visible.map((el) => el.textContent)).toEqual(['Sự kiện 1', 'Sự kiện 2', 'Sự kiện 3']);
    fireEvent.click(within(cell).getByText('12'));
    expect(await screen.findByRole('heading', { name: 'Thứ Năm 12/11/2026' })).toBeTruthy();
    expect(headers()).toEqual(['T5 12/11']);
    expect(search().get('view')).toBe('day');
  });

  it('SPEC-8/AC-74: chọn 12/11 ở view tuần, chuyển sang ngày rồi tháng vẫn giữ 12/11', async () => {
    serve(() => json(200, eventsFixture.body));
    open('/calendar?view=week&date=2026-11-12');
    await screen.findByRole('heading', { name: '9/11/2026 – 15/11/2026' });
    fireEvent.click(screen.getByRole('button', { name: calendarStrings.views.day }));
    expect(await screen.findByRole('heading', { name: 'Thứ Năm 12/11/2026' })).toBeTruthy();
    expect(headers()).toEqual(['T5 12/11']);
    fireEvent.click(screen.getByRole('button', { name: calendarStrings.views.month }));
    expect(await screen.findByRole('heading', { name: 'Tháng 11/2026' })).toBeTruthy();
    const selected = document.querySelector('td.fc-daygrid-day.cal-selected') as HTMLElement;
    expect(selected.getAttribute('data-date')).toBe('2026-11-12');
    expect(search().get('date')).toBe('2026-11-12');
  });

  it('SPEC-8/AC-75: chuyển tuần mà đọc lịch lỗi thì banner có Thử lại, tuần đã tải vẫn hiện', async () => {
    serve((url) => (url.searchParams.get('from') === '2026-11-09' ? json(200, eventsFixture.body) : json(503, { code: 'GOOGLE_UNAVAILABLE' })));
    open('/calendar?date=2026-11-12');
    await screen.findByText('Họp kế hoạch');
    fireEvent.click(screen.getByRole('button', { name: calendarStrings.next }));
    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText(calendarStrings.loadError)).toBeTruthy();
    expect(within(banner).getByRole('button', { name: calendarStrings.retry })).toBeTruthy();
    expect(await screen.findByText('Họp kế hoạch')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '9/11/2026 – 15/11/2026' })).toBeTruthy();

    serve(() => json(200, emptyFixture.body));
    fireEvent.click(within(banner).getByRole('button', { name: calendarStrings.retry }));
    expect(await screen.findByRole('heading', { name: '16/11/2026 – 22/11/2026' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('SPEC-8/AC-89: lịch đang tải thì lưới tuần hiện với skeleton ở vị trí sự kiện', async () => {
    serve(() => new Promise<Response>(() => {}));
    open('/calendar?date=2026-11-12');
    expect(await screen.findByRole('heading', { name: '9/11/2026 – 15/11/2026' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(calendarStrings.loading);
    await waitFor(() => expect(column('2026-11-12').querySelectorAll('.cal-skeleton').length).toBeGreaterThan(0));
    expect(document.querySelectorAll('.fc-timegrid-event').length).toBe(0);
  });

  it('SPEC-8/AC-90: tuần 16/11 tới 22/11 rỗng: lưới trống không câu báo; bấm 10:00 thứ Ba mở form với start 10:00 ngày 17/11', async () => {
    serve(() => json(200, emptyFixture.body));
    const { container } = open('/calendar?date=2026-11-17');
    await screen.findByRole('heading', { name: '16/11/2026 – 22/11/2026' });
    await waitFor(() => expect(eventCalls()).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(container.querySelectorAll('.fc-event, .cal-skeleton').length).toBe(0);
    expect(container.querySelector('.fc-view-harness')?.textContent?.replace(/\d{2}:\d{2}|T\d \d+\/11|CN \d+\/11/g, '').replace(calendarStrings.allDay, '').trim()).toBe('');
    clickSlot('2026-11-17', '10:00');
    await waitFor(() => expect(search().get('new')).toBe('2026-11-17T10:00'));
  });

  it('SPEC-8/AC-50: thẻ img với onerror trong tiêu đề hiện đúng văn bản ở view tuần, ngày, tháng; không mã nào chạy; ESLint cấm dangerouslySetInnerHTML', async () => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    const alertSpy = vi.fn();
    vi.stubGlobal('alert', alertSpy);
    serve(() => json(200, { ...eventsFixture.body, events: [{ ...baseEvent, title: evil }] }));
    open('/calendar?date=2026-11-12');
    for (const view of [null, calendarStrings.views.day, calendarStrings.views.month]) {
      if (view !== null) fireEvent.click(screen.getByRole('button', { name: view }));
      await waitFor(() => expect(screen.getByText(evil)).toBeTruthy());
      expect(document.querySelector('img[src="x"]')).toBeNull();
    }
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    expect(alertSpy).not.toHaveBeenCalled();

    // SPEC-8/R-16, DSN-2/RZ-16: luật ESLint chặn dangerouslySetInnerHTML trong apps/web/src/calendar.
    const root = `${process.cwd().replace(/\/apps\/web$/, '')}/`;
    const [result] = await new ESLint({ cwd: root }).lintText('export const X = () => <div dangerouslySetInnerHTML={{ __html: "" }} />;\n', {
      filePath: `${root}apps/web/src/calendar/Probe.tsx`,
    });
    expect(result.messages.map((m) => [m.ruleId, m.message.startsWith('SPEC-8/R-16')])).toContainEqual(['no-restricted-syntax', true]);
  }, 20000);
});
