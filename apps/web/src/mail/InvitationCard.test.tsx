import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCompanyTimezone } from './company-config';
import { CalendarScreen } from '../calendar/CalendarScreen';
import { ConversationScreen } from './ConversationScreen';
import { InvitationCard, invitationStrings } from './InvitationCard';

import threadFixture from '../../../../fixtures/mail-thread-invitation.response.json';
import targetFixture from '../../../../fixtures/calendar-invitation-target.response.json';
import requestFixture from '../../../../fixtures/calendar-invitation-target.request.json';
import emptyEvents from '../../../../fixtures/calendar-events.empty.response.json';
import missingFixture from '../../../../fixtures/calendar-invitation-target.missing.response.json';

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const invitation = threadFixture.body.invitation;
const messageId = invitation.messageId;
// Hội thoại một thư: danh sách thư theo DSN-1, trường invitation đúng fixture của API-11.
const detail = {
  threadId: 'T1',
  messages: [
    {
      id: messageId,
      sent: false,
      expanded: true,
      internalDate: Date.parse('2026-11-05T08:00:00+07:00'),
      sender: { name: 'B', address: 'b@example.test' },
      snippet: 'Mời họp',
      to: ['a@example.test'],
      content: 'Mời họp',
      attachments: [],
    },
  ],
  ...threadFixture.body,
};

describe('InvitationCard', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let location = '';
  function Probe() {
    const loc = useLocation();
    location = `${loc.pathname}${loc.search}`;
    return null;
  }
  const serve = (target: Response | (() => Response)) =>
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      if (url.pathname === '/api/mail/threads/T1') return json(200, detail);
      if (url.pathname === '/api/calendar/invitation-target') {
        expect(url.searchParams.get('messageId')).toBe(requestFixture.query.messageId);
        return typeof target === 'function' ? target() : target;
      }
      if (url.pathname === '/api/calendar/events') return json(200, emptyEvents.body);
      return json(204);
    });
  const openCard = () =>
    render(
      <MemoryRouter initialEntries={['/mail']}>
        <Probe />
        <Routes>
          <Route path="/mail" element={<InvitationCard invitation={invitation} timeZone="Asia/Ho_Chi_Minh" />} />
          <Route path="/calendar" element={<p>calendar</p>} />
        </Routes>
      </MemoryRouter>,
    );

  beforeEach(() => {
    fetchMock.mockReset();
    resetCompanyTimezone();
    vi.stubGlobal('fetch', fetchMock);
    location = '';
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('SPEC-8/AC-66: thư lời mời "Họp kế hoạch" 10:00 12/11 hiện thẻ "Đây là lời mời họp", không có Yes/Maybe/No; bấm link mở lịch tại sự kiện ngày 12/11', async () => {
    serve(json(200, targetFixture.body));
    render(
      <MemoryRouter initialEntries={['/mail/T1']}>
        <Probe />
        <Routes>
          <Route path="/mail/T1" element={<ConversationScreen threadId="T1" />} />
          <Route path="/calendar" element={<p>calendar</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const card = await screen.findByRole('region', { name: 'Đây là lời mời họp' });
    expect(within(card).getByText('Họp kế hoạch')).toBeTruthy();
    expect(within(card).getByText('10:00, 12/11/2026')).toBeTruthy();
    for (const answer of ['Yes', 'Maybe', 'No']) expect(screen.queryByRole('button', { name: answer })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: invitationStrings.open }));
    await screen.findByText('calendar');
    expect(location).toBe('/calendar?date=2026-11-12&event=evt_9f2c');
  });

  it('SPEC-8/AC-93: lời mời chưa đồng bộ, bấm link thì chờ app đồng bộ rồi mở sự kiện "Họp kế hoạch"', async () => {
    let release: (r: Response) => void = () => undefined;
    serve(() => new Promise<Response>((resolve) => (release = resolve)) as unknown as Response);
    openCard();
    const link = screen.getByRole('button', { name: invitationStrings.open });
    fireEvent.click(link);
    expect(await screen.findByText(invitationStrings.syncing)).toBeTruthy();
    expect((link as HTMLButtonElement).disabled).toBe(true);
    release(json(200, targetFixture.body));
    await screen.findByText('calendar');
    expect(location).toBe('/calendar?date=2026-11-12&event=evt_9f2c');
  });

  it('SPEC-8/AC-94: dữ liệu lịch không đọc được, lịch mở ngày 12/11 kèm câu "Lời mời chưa có trên lịch"', async () => {
    serve(json(200, missingFixture.body));
    render(
      <MemoryRouter initialEntries={['/mail']}>
        <Probe />
        <Routes>
          <Route path="/mail" element={<InvitationCard invitation={invitation} timeZone="Asia/Ho_Chi_Minh" />} />
          <Route path="/calendar" element={<CalendarScreen now={() => new Date('2026-11-05T09:30:00+07:00')} />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: invitationStrings.open }));
    expect(await screen.findByText('Lời mời chưa có trên lịch')).toBeTruthy();
    expect(location).toBe('/calendar?date=2026-11-12&notice=missing');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('9/11/2026 – 15/11/2026');
  });

  it('502 CALENDAR_SYNC_DENIED hiện details.message; 503 hiện câu thử lại', async () => {
    serve(json(502, { code: 'CALENDAR_SYNC_DENIED', details: { message: 'Hub chưa được cấp quyền lịch' } }));
    openCard();
    fireEvent.click(screen.getByRole('button', { name: invitationStrings.open }));
    expect((await screen.findByRole('alert')).textContent).toBe('Hub chưa được cấp quyền lịch');
    serve(json(503));
    fireEvent.click(screen.getByRole('button', { name: invitationStrings.open }));
    expect((await screen.findByText(invitationStrings.failed)).getAttribute('role')).toBe('alert');
  });
});
