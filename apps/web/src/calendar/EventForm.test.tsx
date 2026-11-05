import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { EventForm, eventFormStrings } from './EventForm';

import createRequest from '../../../../fixtures/calendar-create.request.json';
import createResponse from '../../../../fixtures/calendar-create.response.json';
import noSendAs from '../../../../fixtures/calendar-create.no-send-as.response.json';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const alias = {
  address: 'an@inapps.net',
  displayName: 'An',
  role: 'alias',
  mustChangePassword: false,
  resetNotices: [],
} as const;
const TZ = 'Asia/Ho_Chi_Minh';

describe('EventForm', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const onSaved = vi.fn();
  const show = () => render(<EventForm start="2026-11-12T10:00" timeZone={TZ} onClose={() => {}} onSaved={onSaved} />);
  const fill = () => {
    const body = createRequest.body;
    fireEvent.change(screen.getByLabelText(eventFormStrings.title), {
      target: { value: body.title },
    });
    fireEvent.change(screen.getByLabelText(eventFormStrings.guests), {
      target: { value: body.guests.join(', ') },
    });
    fireEvent.change(screen.getByLabelText(eventFormStrings.location), {
      target: { value: body.location },
    });
    fireEvent.change(screen.getByLabelText(eventFormStrings.description), {
      target: { value: body.description },
    });
    fireEvent.click(screen.getByLabelText(eventFormStrings.meet));
  };

  beforeEach(() => {
    fetchMock.mockReset();
    onSaved.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    sessionStore.reset();
    sessionStore.set(alias);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStore.reset();
  });

  it('SPEC-8/AC-65: chọn Meet thì không có ô "truy cập mở" và có dòng hướng dẫn các bước admin', () => {
    show();
    expect(screen.queryByText(eventFormStrings.adminSteps)).toBeNull();
    fireEvent.click(screen.getByLabelText(eventFormStrings.meet));
    expect(screen.getByText(eventFormStrings.adminSteps)).toBeTruthy();
    expect(screen.queryByLabelText(/truy cập mở/i)).toBeNull();
    expect(screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label') ?? (box as HTMLInputElement).labels?.[0]?.textContent)).toEqual([
      eventFormStrings.allDay,
      eventFormStrings.meet,
    ]);
  });

  it('F-01: form mở với giờ của ô, ghi lời mời gửi từ địa chỉ alias, gửi đúng request của fixture', async () => {
    fetchMock.mockResolvedValue(json(201, createResponse.body));
    show();
    expect((screen.getByLabelText(eventFormStrings.start) as HTMLInputElement).value).toBe('2026-11-12T10:00');
    expect((screen.getByLabelText(eventFormStrings.end) as HTMLInputElement).value).toBe('2026-11-12T11:00');
    expect(screen.getByText(eventFormStrings.sentFrom('an@inapps.net'))).toBeTruthy();
    fill();
    fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    const [path, init] = fetchMock.mock.calls[0];
    expect(path).toBe('/api/calendar/events');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual(createRequest.body);
  });

  it('F-01 bước 7: alias chưa có send-as thì form hiện câu lỗi của server', async () => {
    fetchMock.mockResolvedValue(json(noSendAs.status, noSendAs.body));
    show();
    fill();
    fireEvent.click(screen.getByRole('button', { name: eventFormStrings.save }));
    expect(await screen.findByText('Alias chưa sẵn sàng gửi thư, liên hệ admin')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
  });
});
