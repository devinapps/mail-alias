import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { eventActionStrings } from './EventActions';
import { EventDetail } from './EventDetail';
import { EventForm, eventFormStrings } from './EventForm';

import detailFixture from '../../../../fixtures/calendar-event-detail.response.json';
import updateRequest from '../../../../fixtures/calendar-update.request.json';
import updateResponse from '../../../../fixtures/calendar-update.response.json';
import cancelResponse from '../../../../fixtures/calendar-cancel.response.json';
import rsvpRequest from '../../../../fixtures/calendar-rsvp.request.json';
import rsvpResponse from '../../../../fixtures/calendar-rsvp.response.json';
import rsvpNotRecorded from '../../../../fixtures/calendar-rsvp.not-recorded.response.json';
import resendRequest from '../../../../fixtures/calendar-resend.request.json';
import resendResponse from '../../../../fixtures/calendar-resend.response.json';
import createRequest from '../../../../fixtures/calendar-create.request.json';
import createPartial from '../../../../fixtures/calendar-create.partial.response.json';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const TZ = 'Asia/Ho_Chi_Minh';
const detail = detailFixture.body;
const alias = {
  address: 'an@inapps.net',
  displayName: 'An',
  role: 'alias',
  mustChangePassword: false,
  resetNotices: [],
} as const;

type Route = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

describe('EventActions', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const calls = () => fetchMock.mock.calls.map(([input, init]) => ({ url: new URL(String(input), 'http://web.test'), init }));
  const serve = (body: unknown, route: Route = () => json(404)) =>
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === `/api/calendar/events/${detail.id}` && (init?.method ?? 'GET') === 'GET') return json(200, body);
      return route(url, init);
    });
  const onClose = vi.fn();
  const onChanged = vi.fn();
  const show = () => render(<EventDetail id={detail.id} timeZone={TZ} onClose={onClose} onChanged={onChanged} />);

  beforeEach(() => {
    fetchMock.mockReset();
    onClose.mockReset();
    onChanged.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(alias);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    sessionStore.reset();
  });

  it('SPEC-8/AC-18: sự kiện có 3 khách, A bấm hủy: hộp xác nhận nêu 3 khách và địa chỉ A; xác nhận mới gửi lệnh hủy rồi gỡ sự kiện', async () => {
    const guests = ['b@example.com', 'c@example.com', 'd@example.com'].map((address) => ({ address, response: 'needsAction' }));
    serve({ ...detail, guests }, (url, init) => (init?.method === 'DELETE' ? json(cancelResponse.status, cancelResponse.body) : json(404)));
    show();
    fireEvent.click(await screen.findByRole('button', { name: eventActionStrings.cancelEvent }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(eventActionStrings.cancelQuestion(3, detail.organizer))).toBeTruthy();
    expect(dialog.textContent).toContain('3 khách');
    expect(dialog.textContent).toContain('an@inapps.net');
    expect(calls().some((call) => call.init?.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: eventActionStrings.confirmCancel }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    const del = calls().find((call) => call.init?.method === 'DELETE');
    expect(del?.url.pathname).toBe('/api/calendar/events/evt_9f2c');
    expect(del?.url.searchParams.get('scope')).toBe('all');
  });

  it('SPEC-8/AC-37: A là người tổ chức mở sự kiện của mình: không có nút Yes/Maybe/No, có nút sửa và hủy', async () => {
    serve(detail);
    show();
    await screen.findByRole('button', { name: eventActionStrings.edit });
    expect(screen.getByRole('button', { name: eventActionStrings.cancelEvent })).toBeTruthy();
    for (const name of ['Yes', 'Maybe', 'No']) expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('SPEC-8/R-12: alias là khách thấy Yes/Maybe/No, không thấy sửa và hủy; bấm Yes ghi câu trả lời', async () => {
    serve({ ...detail, isOrganizer: false, isGuest: true, organizer: 'b@example.com' }, (url, init) =>
      init?.method === 'POST' && url.pathname.endsWith('/rsvp') ? json(rsvpResponse.status, rsvpResponse.body) : json(404),
    );
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    expect(screen.queryByRole('button', { name: eventActionStrings.edit })).toBeNull();
    expect(screen.queryByRole('button', { name: eventActionStrings.cancelEvent })).toBeNull();
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Yes' }).getAttribute('aria-pressed')).toBe('true'));
    const rsvp = calls().find((call) => call.url.pathname.endsWith('/rsvp'));
    expect(JSON.parse(String(rsvp?.init?.body))).toEqual(rsvpRequest.body);
  });

  it('SPEC-8/F-04 bước 3: không ghi được câu trả lời thì báo lỗi thay vì thành công', async () => {
    serve({ ...detail, isOrganizer: false, isGuest: true, organizer: 'b@example.com' }, () => json(rsvpNotRecorded.status, rsvpNotRecorded.body));
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Maybe' }));
    expect(await screen.findByText(rsvpNotRecorded.body.details.message)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Maybe' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('SPEC-8/F-02: người tổ chức sửa giờ; form điền sẵn, gửi PATCH scope=all với trường sửa được', async () => {
    serve(detail, (url, init) => (init?.method === 'PATCH' ? json(updateResponse.status, updateResponse.body) : json(404)));
    show();
    fireEvent.click(await screen.findByRole('button', { name: eventActionStrings.edit }));
    expect((screen.getByLabelText(eventFormStrings.title) as HTMLInputElement).value).toBe(detail.title);
    expect((screen.getByLabelText(eventFormStrings.start) as HTMLInputElement).value).toBe('2026-11-12T10:00');
    expect(screen.queryByLabelText(eventFormStrings.repeat)).toBeNull();
    expect(screen.queryByRole('radio', { name: eventActionStrings.scopeThis })).toBeNull();
    fireEvent.change(screen.getByLabelText(eventFormStrings.start), { target: { value: '2026-11-12T15:00' } });
    fireEvent.change(screen.getByLabelText(eventFormStrings.end), { target: { value: '2026-11-12T16:00' } });
    fireEvent.change(screen.getByLabelText(eventFormStrings.guests), { target: { value: updateRequest.body.guests.join(', ') } });
    fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    const patch = calls().find((call) => call.init?.method === 'PATCH');
    expect(patch?.url.pathname).toBe('/api/calendar/events/evt_9f2c');
    expect(patch?.url.searchParams.get('scope')).toBe(updateRequest.query.scope);
    expect(JSON.parse(String(patch?.init?.body))).toMatchObject(updateRequest.body);
  });

  it('SPEC-8/AC-82: sự kiện lặp, A sửa giờ và chọn "lần này": PATCH gửi scope=this', async () => {
    serve({ ...detail, recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' }, (url, init) => (init?.method === 'PATCH' ? json(updateResponse.status, updateResponse.body) : json(404)));
    show();
    fireEvent.click(await screen.findByRole('button', { name: eventActionStrings.edit }));
    fireEvent.click(screen.getByRole('radio', { name: eventActionStrings.scopeThis }));
    fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls().find((call) => call.init?.method === 'PATCH')?.url.searchParams.get('scope')).toBe('this');
  });

  it('SPEC-8/AC-83: sự kiện lặp, A sửa giờ và chọn "mọi lần": PATCH gửi scope=all', async () => {
    serve({ ...detail, recurrence: 'RRULE:FREQ=WEEKLY;COUNT=4' }, (url, init) => (init?.method === 'PATCH' ? json(updateResponse.status, updateResponse.body) : json(404)));
    show();
    fireEvent.click(await screen.findByRole('button', { name: eventActionStrings.edit }));
    fireEvent.click(screen.getByRole('radio', { name: eventActionStrings.scopeAll }));
    fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls().find((call) => call.init?.method === 'PATCH')?.url.searchParams.get('scope')).toBe('all');
  });

  it('SPEC-8/F-02 bước 5: sửa lưu được mà thư lỗi thì thấy "Đã lưu, nhưng gửi lời mời lỗi" và nút Gửi lại', async () => {
    serve(detail, (url, init) => (init?.method === 'PATCH' ? json(200, { ...updateResponse.body, outcome: 'partial' }) : json(404)));
    show();
    fireEvent.click(await screen.findByRole('button', { name: eventActionStrings.edit }));
    fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
    expect(await screen.findByText(eventActionStrings.partial)).toBeTruthy();
    expect(screen.getByRole('button', { name: eventActionStrings.resend })).toBeTruthy();
  });

  describe('EventForm', () => {
    const onSaved = vi.fn();
    const fill = () => {
      const body = createRequest.body;
      fireEvent.change(screen.getByLabelText(eventFormStrings.title), { target: { value: body.title } });
      fireEvent.change(screen.getByLabelText(eventFormStrings.guests), { target: { value: body.guests.join(', ') } });
    };
    const create = (route: Route) => {
      fetchMock.mockImplementation(async (input, init) => route(new URL(String(input), 'http://web.test'), init));
      render(<EventForm start="2026-11-12T10:00" timeZone={TZ} onClose={() => {}} onSaved={onSaved} />);
      fill();
    };
    beforeEach(() => onSaved.mockReset());

    it('SPEC-8/AC-43: chọn lặp hằng tuần 4 lần, gửi recurrence RRULE:FREQ=WEEKLY;COUNT=4', async () => {
      create(() => json(201, { ...createPartial.body, outcome: 'sent', message: undefined }));
      fireEvent.change(screen.getByLabelText(eventFormStrings.repeat), { target: { value: 'WEEKLY' } });
      fireEvent.click(screen.getByRole('radio', { name: eventFormStrings.endCount }));
      fireEvent.change(screen.getByLabelText(eventFormStrings.count), { target: { value: '4' } });
      fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
      expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).recurrence).toBe('RRULE:FREQ=WEEKLY;COUNT=4');
    });

    it('SPEC-8/R-13: lặp hằng ngày kết thúc theo ngày, gửi UNTIL', async () => {
      create(() => json(201, { ...createPartial.body, outcome: 'sent', message: undefined }));
      fireEvent.change(screen.getByLabelText(eventFormStrings.repeat), { target: { value: 'DAILY' } });
      fireEvent.click(screen.getByRole('radio', { name: eventFormStrings.endDate }));
      fireEvent.change(screen.getByLabelText(eventFormStrings.until), { target: { value: '2026-11-30' } });
      fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
      expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)).recurrence).toBe('RRULE:FREQ=DAILY;UNTIL=20261130');
    });

    it('SPEC-8/AC-53: gửi thư lỗi khi tạo, người dùng thấy "Đã lưu, nhưng gửi lời mời lỗi" thay vì thành công, có nút Gửi lại', async () => {
      create(() => json(createPartial.status, createPartial.body));
      fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
      expect(await screen.findByText(createPartial.body.message)).toBeTruthy();
      expect(screen.getByRole('button', { name: eventActionStrings.resend })).toBeTruthy();
      expect(onSaved).not.toHaveBeenCalled();
    });

    it('SPEC-8/AC-91: bấm Gửi lại hai lần liên tiếp: nút khóa trong lúc gửi, chỉ một yêu cầu gửi lại', async () => {
      let release: (response: Response) => void = () => {};
      create((url) => {
        if (url.pathname.endsWith('/resend')) return new Promise<Response>((resolve) => (release = resolve));
        return json(createPartial.status, createPartial.body);
      });
      fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
      const resend = await screen.findByRole('button', { name: eventActionStrings.resend });
      fireEvent.click(resend);
      fireEvent.click(resend);
      expect((resend as HTMLButtonElement).disabled).toBe(true);
      const resends = calls().filter((call) => call.url.pathname.endsWith('/resend'));
      expect(resends).toHaveLength(1);
      expect(resends[0]?.url.pathname).toBe(`/api/calendar/events/${resendRequest.params.id}/resend`);
      await act(async () => release(json(resendResponse.status, resendResponse.body)));
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    });

    it('SPEC-8/AC-92: gửi lại vẫn lỗi thì vẫn hiện "Đã lưu, nhưng gửi lời mời lỗi" và nút Gửi lại', async () => {
      create((url) => (url.pathname.endsWith('/resend') ? json(200, { outcome: 'partial' }) : json(createPartial.status, createPartial.body)));
      fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
      fireEvent.click(await screen.findByRole('button', { name: eventActionStrings.resend }));
      await vi.waitFor(() => expect(calls().some((call) => call.url.pathname.endsWith('/resend'))).toBe(true));
      await vi.waitFor(() => expect((screen.getByRole('button', { name: eventActionStrings.resend }) as HTMLButtonElement).disabled).toBe(false));
      expect(screen.getByText(eventActionStrings.partial)).toBeTruthy();
    });
  });
});
