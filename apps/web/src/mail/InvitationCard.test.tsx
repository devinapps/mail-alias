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

  it('SPEC-8/AC-66: thẻ lời mời nằm trên nội dung thư, có Yes, No, Maybe; bấm "Mở trên lịch" mở lịch tại sự kiện ngày 12/11', async () => {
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
    const card = await screen.findByRole('region', { name: invitationStrings.heading });
    expect(within(card).getByText('Họp kế hoạch')).toBeTruthy();
    expect(card.compareDocumentPosition(screen.getByRole('button', { name: invitationStrings.showOriginal })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getAllByRole('button', { name: /^(Yes|No|Maybe)$/ }).map((b) => b.textContent)).toEqual(['Yes', 'No', 'Maybe']);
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

  // PLAN-9/TK-37: thẻ hai cột (SPEC-8/R-25 1.0.0).
  const base = {
    ...invitation,
    title: 'Test attach file',
    start: '2026-11-19T14:30:00+07:00',
    end: '2026-11-19T15:30:00+07:00',
    location: 'Ho Chi Minh City, Vietnam',
    organizer: 'hoa.nguyen@inapps.net',
    organizerIsAlias: false,
    cancelled: false,
    event: { id: 'evt_9f2c', isOrganizer: false, isGuest: true, myResponse: 'needsAction', meet: { code: 'iik-cozj-jmf', joinUrl: 'https://meet.google.com/iik-cozj-jmf' } },
    attachments: [{ title: 'InApps_Leadership_Operating_Sheet_Q3.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', url: 'https://drive.google.com/open?id=1' }],
  };
  type Inv = typeof base;
  const calls: string[] = [];
  const serveCard = (handlers: { rsvp?: () => Response | Promise<Response>; target?: () => Response }) =>
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      calls.push(`${init?.method ?? 'GET'} ${url.pathname}`);
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      if (url.pathname.endsWith('/rsvp')) return handlers.rsvp ? handlers.rsvp() : json(200, { myResponse: JSON.parse(String(init?.body)).response, outcome: 'sent' });
      if (url.pathname === '/api/calendar/invitation-target') return handlers.target ? handlers.target() : json(200, { eventId: 'evt_new' });
      return json(204);
    });
  const showCard = (value: Partial<Inv> | Record<string, unknown>, onSynced = () => {}) => {
    calls.length = 0;
    return render(
      <MemoryRouter initialEntries={['/mail']}>
        <Routes>
          <Route path="/mail" element={<InvitationCard invitation={{ ...base, ...value } as never} timeZone="Asia/Ho_Chi_Minh" onSynced={onSynced} />} />
        </Routes>
      </MemoryRouter>,
    );
  };
  const card = () => screen.getByRole('region', { name: invitationStrings.heading });
  const answer = (name: string) => within(card()).queryByRole('button', { name });

  it('SPEC-8/AC-104: cột trái giờ, tiêu đề, địa điểm, người tổ chức, Yes No Maybe; cột phải nút Meet, mã, chip tệp, Mở trên lịch', () => {
    serveCard({});
    showCard({});
    const left = within(card()).getByTestId('invitation-main');
    expect(left.textContent).toContain('19/11/2026 · 14:30 – 15:30');
    expect(within(left).getByText('Test attach file')).toBeTruthy();
    expect(left.textContent).toContain('Ho Chi Minh City, Vietnam');
    expect(left.textContent).toContain('hoa.nguyen@inapps.net');
    const side = within(card()).getByTestId('invitation-side');
    const meet = within(side).getByRole('link', { name: invitationStrings.joinMeet });
    expect([meet.getAttribute('href'), meet.getAttribute('target'), meet.getAttribute('rel')]).toEqual(['https://meet.google.com/iik-cozj-jmf', '_blank', 'noopener noreferrer']);
    expect(side.textContent).toContain('iik-cozj-jmf');
    expect(within(side).getByTestId('link-chip').getAttribute('href')).toBe('https://drive.google.com/open?id=1');
    expect(within(side).getByRole('button', { name: invitationStrings.open })).toBeTruthy();
  });

  it('SPEC-8/AC-106: bấm Yes ghi câu trả lời cho sự kiện trên lịch, Yes ở trạng thái đã chọn', async () => {
    serveCard({});
    showCard({});
    fireEvent.click(answer('Yes')!);
    await vi.waitFor(() => expect(answer('Yes')!.getAttribute('aria-pressed')).toBe('true'));
    expect(calls).toContain('POST /api/calendar/events/evt_9f2c/rsvp');
  });

  it('SPEC-8/AC-107, SPEC-8/AC-120: sự kiện chưa có trên lịch (hoặc đọc lịch lỗi): bấm Maybe thì đồng bộ, trả lời sự kiện vừa nhập rồi tải lại thẻ', async () => {
    serveCard({});
    const synced = vi.fn();
    showCard({ event: null, attachments: [] }, synced);
    fireEvent.click(answer('Maybe')!);
    await vi.waitFor(() => expect(synced).toHaveBeenCalled());
    expect(calls.filter((c) => !c.includes('config'))).toEqual(['GET /api/calendar/invitation-target', 'POST /api/calendar/events/evt_new/rsvp']);
    expect(answer('Maybe')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('SPEC-8/AC-108, SPEC-8/AC-111: A là người tổ chức (trên lịch, hoặc theo lời mời khi chưa đồng bộ): không có nút trả lời', () => {
    serveCard({});
    showCard({ event: { ...base.event, isOrganizer: true, isGuest: false } });
    expect(answer('Yes')).toBeNull();
    cleanup();
    showCard({ event: null, organizerIsAlias: true });
    expect(answer('Yes')).toBeNull();
  });

  it('SPEC-8/AC-109: trả lời lỗi hiện câu lỗi dưới hàng nút, No không được chọn', async () => {
    serveCard({ rsvp: () => json(503) });
    showCard({});
    fireEvent.click(answer('No')!);
    expect(await within(card()).findByText('Không thực hiện được. Hãy thử lại.')).toBeTruthy();
    expect(answer('No')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('SPEC-8/AC-110: không có Meet và tệp: không nút Meet, không chip, vẫn có Mở trên lịch', () => {
    serveCard({});
    showCard({ event: { ...base.event, meet: null }, attachments: [] });
    expect(within(card()).queryByRole('link', { name: invitationStrings.joinMeet })).toBeNull();
    expect(within(card()).queryByTestId('link-chip')).toBeNull();
    expect(within(card()).getByRole('button', { name: invitationStrings.open })).toBeTruthy();
  });

  it('SPEC-8/AC-112, SPEC-8/AC-119: sự kiện đã hủy hoặc thư hủy: nhãn "Sự kiện đã bị hủy", không nút, không Meet, không chip', () => {
    serveCard({});
    showCard({ cancelled: true, event: null });
    expect(within(card()).getByText(invitationStrings.cancelled)).toBeTruthy();
    expect(within(card()).getByText('Test attach file')).toBeTruthy();
    expect(answer('Yes')).toBeNull();
    expect(within(card()).queryByRole('link', { name: invitationStrings.joinMeet })).toBeNull();
    expect(within(card()).queryByTestId('link-chip')).toBeNull();
  });

  it('SPEC-8/AC-113: bấm lại câu đang chọn không gửi; bấm No hai lần nhanh chỉ gửi một lần', async () => {
    let release: (r: Response) => void = () => undefined;
    serveCard({ rsvp: () => new Promise<Response>((resolve) => (release = resolve)) });
    showCard({ event: { ...base.event, myResponse: 'accepted' } });
    fireEvent.click(answer('Yes')!);
    expect(calls.filter((c) => c.endsWith('/rsvp'))).toHaveLength(0);
    fireEvent.click(answer('No')!);
    fireEvent.click(answer('No')!);
    release(json(200, { myResponse: 'declined', outcome: 'sent' }));
    await vi.waitFor(() => expect(answer('No')!.getAttribute('aria-pressed')).toBe('true'));
    expect(calls.filter((c) => c.endsWith('/rsvp'))).toHaveLength(1);
  });

  it('SPEC-8/AC-116: đồng bộ xong vẫn không thấy sự kiện: câu lỗi dưới hàng nút', async () => {
    serveCard({ target: () => json(200, missingFixture.body) });
    showCard({ event: null });
    fireEvent.click(answer('Maybe')!);
    expect(await within(card()).findByText('Không thực hiện được. Hãy thử lại.')).toBeTruthy();
  });

  it('SPEC-8/AC-117: tiêu đề, địa điểm, người tổ chức có markup chỉ hiện dạng văn bản', () => {
    serveCard({});
    const html = '<img src=x onerror=alert(1)>';
    const { container } = showCard({ title: html, location: html, organizer: html });
    expect(within(card()).getAllByText(html, { exact: false }).length).toBeGreaterThan(0);
    expect(container.querySelector('img')).toBeNull();
  });

  it('SPEC-8/AC-118: gửi thư trả lời lỗi: "Đã lưu, nhưng gửi lời mời lỗi" và Gửi lại, Yes vẫn được chọn', async () => {
    serveCard({ rsvp: () => json(200, { myResponse: 'accepted', outcome: 'partial' }) });
    showCard({});
    fireEvent.click(answer('Yes')!);
    expect(await within(card()).findByText('Đã lưu, nhưng gửi lời mời lỗi')).toBeTruthy();
    expect(within(card()).getByRole('button', { name: 'Gửi lại' })).toBeTruthy();
    expect(answer('Yes')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('SPEC-8/AC-114: lời mời chưa đồng bộ, bấm Yes: sau khi trả lời thẻ có nút Meet và chip mà không mở lại hội thoại', async () => {
    const synced = { ...base };
    const before = { ...base, event: null, attachments: [] };
    let bodyCalls = 0;
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      if (url.pathname === '/api/mail/threads/T1') return json(200, { ...detail, invitation: before });
      if (url.pathname === '/api/calendar/invitation-target') return json(200, { eventId: 'evt_9f2c' });
      if (url.pathname.endsWith('/rsvp')) return json(200, { myResponse: JSON.parse(String(init?.body)).response, outcome: 'sent' });
      if (url.pathname === `/api/mail/messages/${messageId}/body`) {
        bodyCalls += 1;
        return json(200, { id: messageId, content: 'Mời họp', attachments: [], invitation: synced });
      }
      return json(204);
    });
    render(
      <MemoryRouter initialEntries={['/mail/T1']}>
        <Routes>
          <Route path="/mail/T1" element={<ConversationScreen threadId="T1" />} />
        </Routes>
      </MemoryRouter>,
    );
    const region = await screen.findByRole('region', { name: invitationStrings.heading });
    expect(within(region).queryByTestId('link-chip')).toBeNull();
    fireEvent.click(within(region).getByRole('button', { name: 'Yes' }));
    expect(await within(region).findByTestId('link-chip')).toBeTruthy();
    expect(within(region).getByRole('link', { name: invitationStrings.joinMeet })).toBeTruthy();
    expect(bodyCalls).toBe(1);
  });

  // PLAN-9/TK-38: thu gọn nội dung gốc (SPEC-8/R-25 2.0.0, SRC-98, SRC-99).
  const openThread = () =>
    render(
      <MemoryRouter initialEntries={['/mail/T1']}>
        <Routes>
          <Route path="/mail/T1" element={<ConversationScreen threadId="T1" />} />
        </Routes>
      </MemoryRouter>,
    );

  it('SPEC-8/AC-121: thư lời mời thu gọn nội dung gốc; bấm "Hiện nội dung gốc" thì hiện, bấm "Ẩn nội dung gốc" thì ẩn', async () => {
    serve(json(200, targetFixture.body));
    openThread();
    const toggle = await screen.findByRole('button', { name: invitationStrings.showOriginal });
    expect(screen.queryByTestId('content')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByTestId('content').textContent).toBe('Mời họp');
    const hide = screen.getByRole('button', { name: invitationStrings.hideOriginal });
    expect(hide.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(hide);
    expect(screen.queryByTestId('content')).toBeNull();
  });

  it('SPEC-8/AC-122: thư không phải lời mời hiện nội dung ngay, không có nút "Hiện nội dung gốc"', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      if (url.pathname === '/api/mail/threads/T1') return json(200, { threadId: 'T1', messages: detail.messages });
      return json(204);
    });
    openThread();
    expect((await screen.findByTestId('content')).textContent).toBe('Mời họp');
    expect(screen.queryByRole('button', { name: invitationStrings.showOriginal })).toBeNull();
  });

  it('SPEC-8/AC-123: thư lời mời có nội dung gốc rỗng không có nút; mở lại hội thoại thì thu gọn lại', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://web.test');
      if (url.pathname === '/config.json') return json(200, { companyTimezone: 'Asia/Ho_Chi_Minh' });
      if (url.pathname === '/api/mail/threads/T1') return json(200, { ...detail, messages: [{ ...detail.messages[0], content: '' }] });
      return json(204);
    });
    openThread();
    await screen.findByRole('region', { name: invitationStrings.heading });
    expect(screen.queryByRole('button', { name: invitationStrings.showOriginal })).toBeNull();
    cleanup();
    serve(json(200, targetFixture.body));
    openThread();
    fireEvent.click(await screen.findByRole('button', { name: invitationStrings.showOriginal }));
    cleanup();
    openThread();
    expect(await screen.findByRole('button', { name: invitationStrings.showOriginal })).toBeTruthy();
    expect(screen.queryByTestId('content')).toBeNull();
  });
});
