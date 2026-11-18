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
      name: eventDetailStrings.join,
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
    expect(screen.getByRole('link', { name: eventDetailStrings.join }).getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(screen.queryByRole('button', { name: /gỡ/i })).toBeNull();
  });

  it('SPEC-8/AC-97: hai tệp "Agenda.pdf" và "Ke hoach": mục "Đính kèm (2)", thẻ là link tab mới không referrer tới link Google', async () => {
    serve({
      ...detail,
      attachments: [
        { title: 'Agenda.pdf', mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1' },
        { title: 'Ke hoach', mimeType: 'application/vnd.google-apps.document', url: 'https://docs.google.com/document/d/2' },
      ],
    });
    show();
    expect(await screen.findByText('Đính kèm (2)')).toBeTruthy();
    const cards = screen.getAllByTestId('link-attachment-card');
    expect(cards.map((card) => card.getAttribute('href'))).toEqual(['https://drive.google.com/file/d/1', 'https://docs.google.com/document/d/2']);
    for (const card of cards) {
      expect(card.getAttribute('target')).toBe('_blank');
      expect(card.getAttribute('rel')).toBe('noopener noreferrer');
      expect(within(card).getByText('Mở')).toBeTruthy();
    }
    expect(within(cards[0]!).getByText('Agenda.pdf')).toBeTruthy();
    expect(within(cards[1]!).getByText('Ke hoach')).toBeTruthy();
  });

  it('SPEC-8/AC-98: sự kiện không có tệp: không có mục Đính kèm', async () => {
    serve({ ...detail, attachments: [] });
    show();
    await screen.findByText(detail.title);
    expect(screen.queryByText(/Đính kèm/)).toBeNull();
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
    expect((await screen.findByRole('link', { name: eventDetailStrings.join })).getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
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
    expect((await screen.findByRole('link', { name: eventDetailStrings.join })).getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('PUT');
  });
});
