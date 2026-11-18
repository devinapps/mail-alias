import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from '../mail/company-config';
import { CalendarScreen } from './CalendarScreen';
import { EventDetail, eventDetailStrings } from './EventDetail';

import detailFixture from '../../../../fixtures/calendar-event-detail.response.json';
import eventsFixture from '../../../../fixtures/calendar-events.response.json';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const TZ = 'Asia/Ho_Chi_Minh';
const detail = detailFixture.body;

describe('EventDetail', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const serve = (body: unknown) =>
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: TZ });
      if (url.pathname === '/api/calendar/events') return json(200, eventsFixture.body);
      return json(200, body);
    });
  const show = () => render(<EventDetail id={detail.id} timeZone={TZ} onClose={() => {}} />);

  beforeEach(() => {
    fetchMock.mockReset();
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('SPEC-8/AC-63: sự kiện có Meet kèm số quay số và PIN hiện Join, mã, số, PIN và ghi chú cho vào; Join mở tab mới không referrer', async () => {
    serve(detail);
    show();
    const join = await screen.findByRole('link', {
      name: eventDetailStrings.joinMeet,
    });
    expect(join.getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(join.getAttribute('target')).toBe('_blank');
    expect(join.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText('abc-defg-hij')).toBeTruthy();
    expect(screen.getByText('842812345678')).toBeTruthy();
    expect(screen.getByText('123')).toBeTruthy();
    expect(screen.getByText(eventDetailStrings.admitNote)).toBeTruthy();
    expect(document.querySelector('a[href^="tel:"]')).toBeNull();
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain('/api/calendar/events/evt_9f2c');
  });

  it('SPEC-8/AC-64: không có Meet, người tổ chức A và khách B đều thấy "Không có cuộc họp video"; chỉ A thấy nút thêm', async () => {
    serve({ ...detail, hasMeet: false, meet: null });
    show();
    expect(await screen.findByText('Không có cuộc họp video')).toBeTruthy();
    expect(screen.getByRole('button', { name: eventDetailStrings.addMeet })).toBeTruthy();
    cleanup();

    serve({
      ...detail,
      hasMeet: false,
      meet: null,
      isOrganizer: false,
      isGuest: true,
      myResponse: 'needsAction',
    });
    show();
    expect(await screen.findByText('Không có cuộc họp video')).toBeTruthy();
    expect(screen.queryByRole('button', { name: eventDetailStrings.addMeet })).toBeNull();
  });

  it('SPEC-8/AC-79: link Meet chỉ trong mô tả được ghi là lấy từ nội dung lời mời, không có nút gỡ', async () => {
    serve({
      ...detail,
      isOrganizer: false,
      isGuest: true,
      meet: { ...detail.meet, dialIn: [], pin: null, source: 'text' },
    });
    show();
    expect(await screen.findByText(eventDetailStrings.fromText)).toBeTruthy();
    expect(screen.getByRole('link', { name: eventDetailStrings.joinMeet }).getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(screen.queryByRole('button', { name: /gỡ/i })).toBeNull();
  });

  it('SPEC-8/AC-97: hai tệp "Agenda.pdf" và "Ke hoach": hai chip mở tab mới không referrer tới link Google', async () => {
    serve({
      ...detail,
      attachments: [
        { title: 'Agenda.pdf', mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1' },
        { title: 'Ke hoach', mimeType: 'application/vnd.google-apps.document', url: 'https://docs.google.com/document/d/2' },
      ],
    });
    show();
    await screen.findByText(detail.title);
    const chips = screen.getAllByTestId('link-chip');
    expect(chips.map((chip) => chip.getAttribute('href'))).toEqual(['https://drive.google.com/file/d/1', 'https://docs.google.com/document/d/2']);
    for (const chip of chips) expect([chip.getAttribute('target'), chip.getAttribute('rel')]).toEqual(['_blank', 'noopener noreferrer']);
    expect(chips[0]!.querySelector('[data-kind="pdf"]')).not.toBeNull();
    expect(chips[1]!.querySelector('[data-kind="doc"]')).not.toBeNull();
  });

  it('SPEC-8/AC-98: sự kiện không có tệp: không có dòng tệp', async () => {
    serve({ ...detail, attachments: [] });
    show();
    await screen.findByText(detail.title);
    expect(document.querySelector('[data-row="files"]')).toBeNull();
  });

  it('SPEC-8/AC-102: tên tệp là markup chỉ hiện dạng văn bản', async () => {
    const name = '<img src=x onerror=alert(1)>.pdf';
    serve({ ...detail, attachments: [{ title: name, mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1' }] });
    const { container } = show();
    expect(await screen.findByText(name)).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('SPEC-8/AC-101: người tổ chức có Meet lấy từ địa điểm: có Join, không nút thêm, không nút gỡ, không "Không có cuộc họp video"', async () => {
    serve({ ...detail, isOrganizer: true, location: 'https://meet.google.com/abc-defg-hij', meet: { ...detail.meet, dialIn: [], pin: null, source: 'text' } });
    show();
    expect((await screen.findByRole('link', { name: eventDetailStrings.joinMeet })).getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(screen.getByText(eventDetailStrings.fromText)).toBeTruthy();
    expect(screen.queryByText(eventDetailStrings.noMeet)).toBeNull();
    expect(screen.queryByRole('button', { name: eventDetailStrings.addMeet })).toBeNull();
    expect(screen.queryByRole('button', { name: /gỡ/i })).toBeNull();
  });

  it('SPEC-8/AC-80: sự kiện có Meet trên tuần đang xem có dấu cuộc họp trên lưới', async () => {
    serve(detail);
    render(
      <MemoryRouter initialEntries={['/calendar?view=week&date=2026-11-12']}>
        <Routes>
          <Route path="/calendar" element={<CalendarScreen now={() => new Date('2026-11-12T09:00:00+07:00')} />} />
        </Routes>
      </MemoryRouter>,
    );
    const title = await screen.findByText('Họp kế hoạch');
    const event = title.closest('.fc-event') as HTMLElement;
    // jsdom không dàn trang nên FullCalendar để harness ẩn; dấu vẫn nằm trong khối sự kiện.
    expect(within(event).getByLabelText(eventDetailStrings.meetMarker).getAttribute('role')).toBe('img');
  });

  it('SPEC-8/AC-64: người tổ chức bấm thêm thì hiện Join của link vừa tạo', async () => {
    serve({ ...detail, hasMeet: false, meet: null });
    show();
    const add = await screen.findByRole('button', { name: eventDetailStrings.addMeet });
    fetchMock.mockImplementationOnce(async () => json(200, { meet: detail.meet }));
    fireEvent.click(add);
    expect((await screen.findByRole('link', { name: eventDetailStrings.joinMeet })).getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('PUT');
  });

  // PLAN-9/TK-39: bố cục popup như Google Calendar (SPEC-8/R-28, SRC-100).
  const guestEvent = {
    ...detail,
    title: 'Test attach file',
    isOrganizer: false,
    isGuest: true,
    myResponse: 'needsAction',
    location: 'Ho Chi Minh City, Vietnam',
    description: 'tét attach file in drive',
    organizer: 'hoa.nguyen@inapps.net',
    guests: [
      { address: 'hoa.nguyen@inapps.net', response: 'accepted' },
      { address: 'dev-test-2@inapps.net', response: 'needsAction' },
    ],
    attachments: [{ title: 'InApps_Leadership_Operating_Sheet_Q3.xlsx', mimeType: null, url: 'https://drive.google.com/open?id=1' }],
  };
  const rows = () => [...document.querySelectorAll('.cal-detail-row')].map((row) => row.getAttribute('data-row'));

  it('SPEC-8/AC-124: thứ tự: thanh trên (Đóng, không Sửa/Hủy), tiêu đề, ngày giờ, Meet, địa điểm, khách "2 khách · 1 Yes · 1 đang chờ", mô tả, tệp; chân "Tham gia?" Yes No Maybe', async () => {
    serve(guestEvent);
    show();
    await screen.findByText('Test attach file');
    const bar = document.querySelector('.cal-detail-bar') as HTMLElement;
    expect(within(bar).getByRole('button', { name: eventDetailStrings.close })).toBeTruthy();
    expect(within(bar).queryByRole('button', { name: 'Sửa' })).toBeNull();
    expect(rows()).toEqual(['meet', 'location', 'guests', 'description', 'files']);
    expect(screen.getByText('2 khách · 1 Yes · 1 đang chờ')).toBeTruthy();
    expect(screen.getByRole('link', { name: eventDetailStrings.joinMeet })).toBeTruthy();
    const footer = document.querySelector('.cal-detail-footer') as HTMLElement;
    expect(within(footer).getByText(eventDetailStrings.going)).toBeTruthy();
    expect(within(footer).getAllByRole('button').map((b) => b.textContent)).toEqual(['Yes', 'No', 'Maybe']);
  });

  it('SPEC-8/AC-125: người tổ chức, không Meet/địa điểm/mô tả/tệp: thanh trên có Sửa, Hủy sự kiện, Đóng; không dòng trống, không chân "Tham gia?"', async () => {
    serve({ ...detail, meet: null, location: null, description: null, attachments: [], guests: [] });
    show();
    await screen.findByText(detail.title);
    const bar = document.querySelector('.cal-detail-bar') as HTMLElement;
    expect(within(bar).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Sửa', 'Hủy sự kiện', eventDetailStrings.close]);
    expect(rows()).not.toContain('location');
    expect(rows()).not.toContain('description');
    expect(rows()).not.toContain('files');
    expect(document.querySelector('.cal-detail-footer')).toBeNull();
  });

  it('SPEC-8/AC-127: bấm Yes ở chân popup: Yes ở trạng thái đã chọn', async () => {
    serve(guestEvent);
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: TZ });
      if (url.pathname.endsWith('/rsvp')) return json(200, { myResponse: JSON.parse(String(init?.body)).response, outcome: 'sent' });
      if (url.pathname === '/api/calendar/events') return json(200, eventsFixture.body);
      return json(200, guestEvent);
    });
    show();
    const footer = (await screen.findByText(eventDetailStrings.going)).closest('.cal-detail-footer') as HTMLElement;
    fireEvent.click(within(footer).getByRole('button', { name: 'Yes' }));
    await vi.waitFor(() => expect(within(footer).getByRole('button', { name: 'Yes' }).getAttribute('aria-pressed')).toBe('true'));
  });


  it('SPEC-8/AC-128: dòng đếm khách "4 khách · 1 Yes · 1 No · 1 Maybe · 1 đang chờ"; A bấm Yes thì thành "4 khách · 2 Yes · 1 No · 1 Maybe"', async () => {
    const four = {
      ...guestEvent,
      guests: [
        { address: 'hoa.nguyen@inapps.net', response: 'accepted' },
        { address: 'b@inapps.net', response: 'declined' },
        { address: 'c@inapps.net', response: 'tentative' },
        { address: 'dev-test-2@inapps.net', response: 'needsAction' },
      ],
    };
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: TZ });
      if (url.pathname.endsWith('/rsvp')) return json(200, { myResponse: JSON.parse(String(init?.body)).response, outcome: 'sent' });
      if (url.pathname === '/api/calendar/events') return json(200, eventsFixture.body);
      return json(200, four);
    });
    show();
    expect(await screen.findByText('4 khách · 1 Yes · 1 No · 1 Maybe · 1 đang chờ')).toBeTruthy();
    fireEvent.click(within(document.querySelector('.cal-detail-footer') as HTMLElement).getByRole('button', { name: 'Yes' }));
    expect(await screen.findByText('4 khách · 2 Yes · 1 No · 1 Maybe')).toBeTruthy();
  });

  it('SPEC-8/AC-129: Meet không có số quay số và PIN: có nút Tham gia và mã, không có dòng quay số hay PIN', async () => {
    serve({ ...guestEvent, meet: { ...detail.meet, dialIn: [], pin: null } });
    show();
    expect(await screen.findByRole('link', { name: eventDetailStrings.joinMeet })).toBeTruthy();
    expect(screen.getByText(detail.meet.code, { exact: false })).toBeTruthy();
    expect(screen.queryByText(new RegExp(eventDetailStrings.dialIn))).toBeNull();
    expect(screen.queryByText(new RegExp(`^${eventDetailStrings.pin}`))).toBeNull();
  });

});
