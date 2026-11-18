import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventDetail, eventDetailStrings } from './EventDetail';
import { eventFormStrings } from './EventForm';
import { meetActionStrings } from './MeetActions';

import detailFixture from '../../../../fixtures/calendar-event-detail.response.json';
import meetFixture from '../../../../fixtures/calendar-meet.response.json';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const TZ = 'Asia/Ho_Chi_Minh';
const detail = detailFixture.body;
const meetPath = `/api/calendar/events/${detail.id}/meet`;

describe('MeetActions', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const serve = (body: unknown, meet: () => Response) =>
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === meetPath) return meet();
      return json(200, body);
    });
  const show = () => render(<EventDetail id={detail.id} timeZone={TZ} onClose={() => {}} />);
  const meetCalls = () => fetchMock.mock.calls.filter(([input]) => String(input) === meetPath);

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('SPEC-8/AC-61: gỡ Meet cần xác nhận cảnh báo người có link; gỡ xong hiện "Không có cuộc họp video" và nhắc gửi cập nhật', async () => {
    serve(detail, () => json(200, { meet: null }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: meetActionStrings.removeMeet }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(meetActionStrings.removeWarning)).toBeTruthy();
    expect(meetCalls()).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: meetActionStrings.confirmRemove }));
    expect(await screen.findByText(eventDetailStrings.noMeet)).toBeTruthy();
    expect(screen.getByText(meetActionStrings.sendUpdatePrompt)).toBeTruthy();
    expect(screen.queryByRole('link', { name: eventDetailStrings.joinMeet })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(meetCalls().map(([, init]) => init?.method)).toEqual(['DELETE']);
    fireEvent.click(screen.getByRole('button', { name: meetActionStrings.sendUpdate }));
    expect(await screen.findByRole('button', { name: eventFormStrings.save })).toBeTruthy();
  });

  it('SPEC-8/AC-61: bấm "Không gỡ" thì không gọi API và Meet giữ nguyên', async () => {
    serve(detail, () => json(200, { meet: null }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: meetActionStrings.removeMeet }));
    fireEvent.click(screen.getByRole('button', { name: meetActionStrings.keep }));
    expect(meetCalls()).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('link', { name: eventDetailStrings.joinMeet })).toBeTruthy();
  });

  it('SPEC-8/AC-61: nút gỡ chỉ cho người tổ chức và Meet lấy từ conferenceData, không cho link lấy từ nội dung', async () => {
    serve({ ...detail, meet: { ...meetFixture.body.meet, source: 'text' } }, () => json(200, {}));
    show();
    await screen.findByRole('link', { name: eventDetailStrings.joinMeet });
    expect(screen.queryByRole('button', { name: meetActionStrings.removeMeet })).toBeNull();
    cleanup();
    serve({ ...detail, isOrganizer: false, isGuest: true }, () => json(200, {}));
    show();
    await screen.findByRole('link', { name: eventDetailStrings.joinMeet });
    expect(screen.queryByRole('button', { name: meetActionStrings.removeMeet })).toBeNull();
  });

  it('SPEC-8/AC-60: Google giới hạn tần suất thì thấy "Chờ một phút rồi thử lại", sự kiện không đổi', async () => {
    serve({ ...detail, hasMeet: false, meet: null }, () =>
      json(429, { code: 'MEET_RATE_LIMITED', details: { message: 'Chờ một phút rồi thử lại' } }),
    );
    show();
    fireEvent.click(await screen.findByRole('button', { name: eventDetailStrings.addMeet }));
    expect(await screen.findByText('Chờ một phút rồi thử lại')).toBeTruthy();
    expect(screen.getByText(eventDetailStrings.noMeet)).toBeTruthy();
    expect(screen.queryByRole('link', { name: eventDetailStrings.joinMeet })).toBeNull();
  });

  it('SPEC-8/AC-61: gỡ trả 502 MEET_NOT_REMOVED không có câu riêng thì hiện câu chung, Meet vẫn hiện', async () => {
    serve(detail, () => json(502, { code: 'MEET_NOT_REMOVED' }));
    show();
    fireEvent.click(await screen.findByRole('button', { name: meetActionStrings.removeMeet }));
    fireEvent.click(screen.getByRole('button', { name: meetActionStrings.confirmRemove }));
    expect(await screen.findByText('Không thực hiện được. Hãy thử lại.')).toBeTruthy();
    expect(screen.getByRole('link', { name: eventDetailStrings.joinMeet })).toBeTruthy();
  });
});
