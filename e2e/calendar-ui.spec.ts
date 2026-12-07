import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page, type Request, type Route } from '@playwright/test';
import { mockApi } from './support/mock-api';

// PLAN-9/TK-23: e2e màn hình lịch qua các luồng SPEC-8/F-01..F-06.
// Theo hạ tầng e2e hiện có (playwright.config.ts chỉ dựng web, không có api), API được giả ở mức trình duyệt bằng page.route;
// dữ liệu trả về lấy từ các tệp fixtures/calendar-*.json và fixtures/mail-thread-invitation.*.json của contract.
// Ảnh chụp đặt tên theo AC kèm bề rộng (w375, w1280), như các spec e2e khác.
const shot = (page: Page, name: string) => `test-results/ui/${name}-w${page.viewportSize()!.width}.png`;

interface Fixture {
  status?: number;
  body?: unknown;
  query?: Record<string, string>;
  params?: Record<string, string>;
}
const fixture = (name: string): Fixture => JSON.parse(readFileSync(resolve(__dirname, '..', 'fixtures', `${name}.json`), 'utf8')) as Fixture;
type Body = Record<string, unknown>;
const bodyOf = (name: string) => fixture(name).body as Body;

const EVENTS = fixture('calendar-events.response');
const EVENTS_EMPTY = fixture('calendar-events.empty.response');
const DETAIL = bodyOf('calendar-event-detail.response');
const DETAIL_ID = fixture('calendar-event-detail.request').params!.id;
const RSVP_ID = fixture('calendar-rsvp.request').params!.id;
const TITLE = DETAIL.title as string;

// Giờ cố định: thứ Năm 12/11/2026 09:30 giờ công ty, ngày của sự kiện trong fixture (tuần 9/11 tới 15/11 như calendar-events.request).
const NOW = new Date('2026-11-12T09:30:00+07:00');

type Answer = Fixture | 'pending' | ((request: Request) => Fixture | 'pending' | Promise<Fixture | 'pending'>);

interface CalendarMock {
  events?: Answer;
  detail?: Answer;
  [key: string]: Answer | undefined;
}

const reply = (route: Route, answer: Fixture) =>
  route.fulfill({ status: answer.status ?? 200, contentType: 'application/json', body: JSON.stringify(answer.body ?? {}) });

// Một route cho mọi lời gọi /api/calendar/*; khóa là "METHOD đường-dẫn-sau-/api/calendar" (vd "POST /events/evt_9f2c/rsvp"), riêng `events` và `detail`.
async function mockCalendar(page: Page, answers: CalendarMock): Promise<Request[]> {
  const seen: Request[] = [];
  await page.clock.setFixedTime(NOW);
  await mockApi(page);
  await page.route(/\/api\/calendar\//, async (route) => {
    const request = route.request();
    seen.push(request);
    const path = new URL(request.url()).pathname.replace(/^\/api\/calendar/, '');
    const key = `${request.method()} ${path}`;
    let answer: Answer | undefined = answers[key];
    if (answer === undefined && key === 'GET /events') answer = answers.events ?? EVENTS_EMPTY;
    if (answer === undefined && request.method() === 'GET' && path.startsWith('/events/')) answer = answers.detail ?? fixture('calendar-event-detail.response');
    if (answer === undefined && key === 'POST /sync') answer = fixture('calendar-sync.response');
    if (answer === undefined) return route.fulfill({ status: 404, contentType: 'application/json', body: '{"code":"MOCK_MISSING"}' });
    const value = typeof answer === 'function' ? await answer(request) : answer;
    if (value === 'pending') return new Promise<void>(() => undefined);
    return reply(route, value);
  });
  return seen;
}

const sent = (seen: Request[], method: string, path: string) => seen.filter((r) => r.method() === method && new URL(r.url()).pathname === `/api/calendar${path}`);

// Bấm ô trống của lưới tuần: cột của ngày, hàng của giờ (FullCalendar timeGrid).
async function clickSlot(page: Page, date: string, time: string) {
  const column = page.locator(`td.fc-timegrid-col[data-date="${date}"]`);
  const row = page.locator(`td.fc-timegrid-slot-lane[data-time="${time}"]`).first();
  await row.scrollIntoViewIfNeeded();
  const c = (await column.boundingBox())!;
  const r = (await row.boundingBox())!;
  await page.mouse.click(c.x + c.width / 2, r.y + r.height / 2);
}

const gridEvent = (page: Page, title: string) => page.locator('.cal-grid .fc-event').filter({ hasText: title });

test.describe('SPEC-8/F-01 tạo sự kiện và mời khách', () => {
  test('SPEC-8/AC-69 bấm ô trống 10:00 mở form tạo; AC-65 chọn Meet có hướng dẫn admin, không có ô truy cập mở; lưu gửi đúng yêu cầu API-03 và sự kiện hiện trên lưới có dấu Meet (AC-80)', async ({ page }) => {
    let created = false;
    const seen = await mockCalendar(page, {
      events: () => (created ? EVENTS : EVENTS_EMPTY),
      'POST /events': () => ((created = true), fixture('calendar-create.response')),
    });
    await page.goto('/calendar?view=week&date=2026-11-12');
    await expect(page.getByRole('heading', { name: '9/11/2026 – 15/11/2026' })).toBeVisible();

    await clickSlot(page, '2026-11-12', '10:00:00');
    const form = page.locator('form.cal-form');
    await expect(form.getByRole('heading', { name: 'Sự kiện mới' })).toBeVisible();
    await expect(form.getByLabel('Bắt đầu')).toHaveValue('2026-11-12T10:00');
    await expect(form.getByText('Lời mời sẽ được gửi từ an@example.test')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-69'), fullPage: true });

    const request = bodyOf('calendar-create.request');
    await form.getByLabel('Tiêu đề').fill(request.title as string);
    await form.getByLabel('Kết thúc').fill('2026-11-12T11:00');
    await form.getByLabel('Khách (cách nhau bằng dấu phẩy)').fill((request.guests as string[]).join(', '));
    await form.getByLabel('Địa điểm').fill(request.location as string);
    await form.getByLabel('Mô tả').fill(request.description as string);
    await form.getByLabel('Thêm Google Meet').check();
    await expect(form.getByText(/Họp truy cập mở chưa được bật/)).toBeVisible();
    await expect(form.getByRole('checkbox', { name: /truy cập mở/i })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-65'), fullPage: true });

    await form.getByRole('button', { name: 'Lưu' }).click();
    await expect(form).toHaveCount(0);
    const posts = sent(seen, 'POST', '/events');
    expect(posts).toHaveLength(1);
    expect(posts[0].postDataJSON()).toEqual(request);

    const event = gridEvent(page, TITLE);
    await expect(event).toBeVisible();
    await expect(event.getByRole('img', { name: 'Có cuộc họp video' })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-80'), fullPage: true });
  });

  test('SPEC-8/AC-10 lưu khi tiêu đề trống: form báo thiếu tiêu đề, không gọi API', async ({ page }) => {
    const seen = await mockCalendar(page, {});
    await page.goto('/calendar?view=week&date=2026-11-12&new=2026-11-12T10:00');
    const form = page.locator('form.cal-form');
    await form.getByRole('button', { name: 'Lưu' }).click();
    await expect(form.getByRole('alert')).toContainText('Thiếu tiêu đề');
    expect(sent(seen, 'POST', '/events')).toHaveLength(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-10'), fullPage: true });
  });

  test('SPEC-8/AC-13 alias không có send-as: form hiện câu của server, sự kiện không lên lịch', async ({ page }) => {
    await mockCalendar(page, { 'POST /events': fixture('calendar-create.no-send-as.response') });
    await page.goto('/calendar?view=week&date=2026-11-12&new=2026-11-12T10:00');
    const form = page.locator('form.cal-form');
    await form.getByLabel('Tiêu đề').fill('Họp nhóm');
    await form.getByLabel('Khách (cách nhau bằng dấu phẩy)').fill('khach@example.com');
    await form.getByRole('button', { name: 'Lưu' }).click();
    await expect(form.getByRole('alert')).toContainText('Alias chưa sẵn sàng gửi thư, liên hệ admin');
    await expect(gridEvent(page, 'Họp nhóm')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-13'), fullPage: true });
  });

  test('SPEC-8/AC-58 Google không trả link Meet: báo người dùng, form giữ nút Lưu để thử lại', async ({ page }) => {
    await mockCalendar(page, { 'POST /events': fixture('calendar-create.meet-failed.response') });
    await page.goto('/calendar?view=week&date=2026-11-12&new=2026-11-12T10:00');
    const form = page.locator('form.cal-form');
    await form.getByLabel('Tiêu đề').fill(TITLE);
    await form.getByLabel('Thêm Google Meet').check();
    await form.getByRole('button', { name: 'Lưu' }).click();
    await expect(form.getByRole('alert')).toContainText('Không tạo được link Meet, chưa gửi lời mời. Thử lại?');
    await expect(form.getByRole('button', { name: 'Lưu' })).toBeEnabled();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-58'), fullPage: true });
  });

  test('SPEC-8/AC-53 thư gửi lỗi: "Đã lưu, nhưng gửi lời mời lỗi" và nút Gửi lại; Gửi lại thành công thì đóng (AC-91)', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const seen = await mockCalendar(page, {
      'POST /events': fixture('calendar-create.partial.response'),
      [`POST /events/${DETAIL_ID}/resend`]: async () => (await gate, fixture('calendar-resend.response')),
    });
    await page.goto('/calendar?view=week&date=2026-11-12&new=2026-11-12T10:00');
    const form = page.locator('form.cal-form');
    await form.getByLabel('Tiêu đề').fill(TITLE);
    await form.getByLabel('Khách (cách nhau bằng dấu phẩy)').fill('khach@example.com');
    await form.getByRole('button', { name: 'Lưu' }).click();
    const partial = page.getByRole('alert').filter({ hasText: 'Đã lưu, nhưng gửi lời mời lỗi' });
    await expect(partial).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-53'), fullPage: true });

    const resend = partial.getByRole('button', { name: 'Gửi lại' });
    await resend.click();
    await expect(resend).toBeDisabled();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-91'), fullPage: true });
    release();
    await expect(partial).toHaveCount(0);
    expect(sent(seen, 'POST', `/events/${DETAIL_ID}/resend`)).toHaveLength(1);
  });

  // PLAN-9/TK-41, SPEC-8/R-29: Drive API-01 giả bằng fixtures/drive-list.response.json, thêm tệp "Agenda.pdf" của AC.
  test('SPEC-8/AC-130 bấm "Thêm tệp", chọn "Agenda.pdf" trong Drive thì form có chip với nút gỡ; bấm gỡ thì chip mất', async ({ page }) => {
    await mockCalendar(page, {});
    const list = fixture('drive-list.response').body as { items: Body[] };
    const agenda = { ...list.items[1], id: 'fil_agenda', name: 'Agenda.pdf' };
    await page.route('**/api/drive/items?**', (route) => reply(route, { status: 200, body: { ...list, items: [list.items[0], agenda] } }));
    await page.goto('/calendar?view=week&date=2026-11-12');
    await clickSlot(page, '2026-11-12', '10:00:00');
    const form = page.locator('form.cal-form');
    await form.getByRole('button', { name: 'Thêm tệp' }).click();
    const picker = form.getByRole('dialog', { name: 'Thêm tệp' });
    await picker.getByRole('button', { name: 'Agenda.pdf' }).click();
    await expect(picker).toHaveCount(0);
    const chip = form.getByTestId('file-chip');
    await expect(chip).toHaveText(/Agenda\.pdf/);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-130'), fullPage: true });
    await form.getByRole('button', { name: 'Gỡ Agenda.pdf' }).click();
    await expect(chip).toHaveCount(0);
  });
});

test.describe('SPEC-8/F-02 sửa hoặc hủy sự kiện', () => {
  test('sửa giờ và khách gửi đúng API-04 (scope all), lưới hiện giờ mới', async ({ page }) => {
    let updated = false;
    const update = fixture('calendar-update.request');
    const seen = await mockCalendar(page, {
      events: () => (updated ? { status: 200, body: { timeZone: 'Asia/Ho_Chi_Minh', events: [bodyOf('calendar-update.response').event] } } : EVENTS),
      [`PATCH /events/${DETAIL_ID}`]: () => ((updated = true), fixture('calendar-update.response')),
    });
    await page.goto('/calendar?view=week&date=2026-11-12');
    await gridEvent(page, TITLE).click();
    const detail = page.getByRole('complementary', { name: TITLE });
    await detail.getByRole('button', { name: 'Sửa' }).click();
    const form = page.locator('form.cal-form');
    await expect(form.getByRole('heading', { name: 'Sửa sự kiện' })).toBeVisible();
    const body = update.body as Body;
    await form.getByLabel('Bắt đầu').fill('2026-11-12T15:00');
    await form.getByLabel('Kết thúc').fill('2026-11-12T16:00');
    await form.getByLabel('Khách (cách nhau bằng dấu phẩy)').fill((body.guests as string[]).join(', '));
    await form.getByRole('button', { name: 'Lưu' }).click();
    await expect(form).toHaveCount(0);

    const patches = sent(seen, 'PATCH', `/events/${DETAIL_ID}`);
    expect(patches).toHaveLength(1);
    expect(new URL(patches[0].url()).searchParams.get('scope')).toBe(update.query!.scope);
    expect(patches[0].postDataJSON()).toMatchObject(body);
    await expect(gridEvent(page, TITLE)).toContainText('15:00');
  });

  test('SPEC-8/AC-18 hủy sự kiện 3 khách: hộp xác nhận nêu 3 khách và địa chỉ gửi; xác nhận thì sự kiện biến khỏi lưới', async ({ page }) => {
    let cancelled = false;
    // Fixture chi tiết có 1 khách; AC-18 cần 3 khách nên thêm 2 địa chỉ cùng dạng.
    const guests = [...(DETAIL.guests as Body[]), { address: 'khach2@example.com', response: 'needsAction' }, { address: 'khach3@example.com', response: 'needsAction' }];
    const seen = await mockCalendar(page, {
      events: () => (cancelled ? EVENTS_EMPTY : EVENTS),
      detail: { status: 200, body: { ...DETAIL, guests } },
      [`DELETE /events/${DETAIL_ID}`]: () => ((cancelled = true), fixture('calendar-cancel.response')),
    });
    await page.goto('/calendar?view=week&date=2026-11-12');
    await gridEvent(page, TITLE).click();
    await page.getByRole('complementary', { name: TITLE }).getByRole('button', { name: 'Hủy sự kiện' }).click();
    const dialog = page.getByRole('dialog', { name: 'Hủy sự kiện?' });
    await expect(dialog).toContainText(`Thư hủy sẽ được gửi tới 3 khách từ ${DETAIL.organizer as string}.`);
    expect(sent(seen, 'DELETE', `/events/${DETAIL_ID}`)).toHaveLength(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-18'), fullPage: true });

    await dialog.getByRole('button', { name: 'Xác nhận hủy' }).click();
    await expect(dialog).toHaveCount(0);
    const deletes = sent(seen, 'DELETE', `/events/${DETAIL_ID}`);
    expect(deletes).toHaveLength(1);
    expect(new URL(deletes[0].url()).searchParams.get('scope')).toBe(fixture('calendar-cancel.request').query!.scope);
    await expect(gridEvent(page, TITLE)).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-18-done'), fullPage: true });
  });
});

test.describe('SPEC-8/F-03 nhận lời mời', () => {
  test('SPEC-8/AC-28 mở lịch đồng bộ một lượt: dòng tóm tắt có "1 từ Spam", nhắc xem Spam và câu chậm vài phút (AC-88); Làm mới chạy thêm một lượt (AC-55)', async ({ page }) => {
    const seen = await mockCalendar(page, {});
    await page.goto('/calendar?view=week&date=2026-11-12');
    await expect(page.getByText('Đã đồng bộ 09:30: 1 mới, 0 câu trả lời cập nhật, 0 đã hủy, 0 lỗi, 1 từ Spam')).toBeVisible();
    await expect(page.getByText('Có lời mời bị xếp vào Spam, hãy xem thư mục Spam.')).toBeVisible();
    await expect(page.getByText('Lời mời vừa tới có thể vài phút sau mới hiện.')).toBeVisible();
    expect(sent(seen, 'POST', '/sync')).toHaveLength(1);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-28'), fullPage: true });
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-88'), fullPage: true });

    // Đổi tuần không đồng bộ; Làm mới thì có.
    await page.getByRole('button', { name: 'Sau' }).click();
    await expect(page.getByRole('heading', { name: '16/11/2026 – 22/11/2026' })).toBeVisible();
    expect(sent(seen, 'POST', '/sync')).toHaveLength(1);
    await page.getByRole('button', { name: 'Làm mới' }).click();
    await expect.poll(() => sent(seen, 'POST', '/sync').length).toBe(2);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-55'), fullPage: true });
  });

  test('SPEC-8/AC-66 thư lời mời: thẻ lời mời ở đầu thư có Yes, No, Maybe; bấm "Mở trên lịch" mở lịch tại sự kiện ngày 12/11', async ({ page }) => {
    const invitation = bodyOf('mail-thread-invitation.response');
    const threadId = fixture('mail-thread-invitation.request').params!.id;
    const messageId = (invitation.invitation as Body).messageId as string;
    const seen = await mockCalendar(page, { events: EVENTS, 'GET /invitation-target': fixture('calendar-invitation-target.response') });
    const message = {
      id: messageId, sent: false, internalDate: NOW.getTime() - 3_600_000, sender: { name: 'Khách', address: 'khach@example.com' }, snippet: TITLE, expanded: true,
      to: ['an@example.test'], date: 'Thu, 05 Nov 2026 09:00:00 +0700', subject: `Invitation: ${TITLE}`, content: TITLE, attachments: [],
    };
    await page.route(`**/api/mail/threads/${threadId}?**`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threadId, messages: [message], ...invitation }) }),
    );
    await page.route(`**/api/mail/threads/${threadId}/read`, (route) => route.fulfill({ status: 204 }));
    await page.goto(`/mail/thread/${threadId}?view=inbox`);
    const card = page.getByRole('region', { name: 'Đây là lời mời họp' });
    await expect(card).toBeVisible();
    await expect(card.getByRole('group', { name: 'Trả lời' }).getByRole('button')).toHaveText(['Yes', 'No', 'Maybe']);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-66'), fullPage: true });

    await page.getByRole('button', { name: 'Mở trên lịch' }).click();
    await expect(page).toHaveURL(/\/calendar\?.*date=2026-11-12/);
    await expect(page).toHaveURL(new RegExp(`event=${DETAIL_ID}`));
    const target = sent(seen, 'GET', '/invitation-target');
    expect(new URL(target[0].url()).searchParams.get('messageId')).toBe(fixture('calendar-invitation-target.request').query!.messageId);
    await expect(page.getByRole('complementary', { name: TITLE })).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-66-calendar'), fullPage: true });
  });
});

test.describe('SPEC-8/F-04 trả lời lời mời', () => {
  // Sự kiện evt_7a10 (calendar-rsvp.request) do người ngoài tổ chức, alias là khách: đổi vai của fixture chi tiết.
  const guestDetail: Fixture = {
    status: 200,
    body: { ...DETAIL, id: RSVP_ID, isOrganizer: false, isGuest: true, organizer: 'khach@example.com', guests: [{ address: DETAIL.organizer, response: 'needsAction' }], meet: null },
  };

  test('SPEC-8/AC-35 khách chọn Yes: gửi API-06 accepted, Yes được chọn sau khi server đọc lại; khách không thấy Sửa, Hủy, Thêm Meet (AC-64)', async ({ page }) => {
    const seen = await mockCalendar(page, { detail: guestDetail, [`POST /events/${RSVP_ID}/rsvp`]: fixture('calendar-rsvp.response') });
    await page.goto(`/calendar?view=week&date=2026-11-12&event=${RSVP_ID}`);
    const detail = page.getByRole('complementary', { name: TITLE });
    const answers = detail.getByRole('group', { name: 'Trả lời' });
    await expect(answers.getByRole('button')).toHaveText(['Yes', 'No', 'Maybe']);
    await expect(detail.getByRole('button', { name: 'Sửa' })).toHaveCount(0);
    await expect(detail.getByRole('button', { name: 'Hủy sự kiện' })).toHaveCount(0);
    await expect(detail.getByText('Không có cuộc họp video')).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Thêm Meet' })).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-64-guest'), fullPage: true });

    await answers.getByRole('button', { name: 'Yes' }).click();
    await expect(answers.getByRole('button', { name: 'Yes' })).toHaveAttribute('aria-pressed', 'true');
    const posts = sent(seen, 'POST', `/events/${RSVP_ID}/rsvp`);
    expect(posts).toHaveLength(1);
    expect(posts[0].postDataJSON()).toEqual(fixture('calendar-rsvp.request').body);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-35'), fullPage: true });
  });

  test('SPEC-8/AC-39 Google ghi câu trả lời không thành: hiện lỗi, không đổi lựa chọn', async ({ page }) => {
    await mockCalendar(page, { detail: guestDetail, [`POST /events/${RSVP_ID}/rsvp`]: fixture('calendar-rsvp.not-recorded.response') });
    await page.goto(`/calendar?view=week&date=2026-11-12&event=${RSVP_ID}`);
    const answers = page.getByRole('group', { name: 'Trả lời' });
    await answers.getByRole('button', { name: 'No' }).click();
    await expect(answers.getByRole('alert')).toContainText('Không ghi được câu trả lời');
    await expect(answers.getByRole('button', { name: 'No' })).toHaveAttribute('aria-pressed', 'false');
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-39'), fullPage: true });
  });

  test('người tổ chức không thấy nút Yes/Maybe/No', async ({ page }) => {
    await mockCalendar(page, {});
    await page.goto(`/calendar?view=week&date=2026-11-12&event=${DETAIL_ID}`);
    const detail = page.getByRole('complementary', { name: TITLE });
    await expect(detail.getByRole('button', { name: 'Sửa' })).toBeVisible();
    await expect(detail.getByRole('group', { name: 'Trả lời' })).toHaveCount(0);
  });
});

test.describe('SPEC-8/F-05 link Meet', () => {
  test('SPEC-8/AC-63 chi tiết có Join, mã, số quay số, PIN, ghi chú cho vào; AC-61 gỡ sau xác nhận, hiện "Không có cuộc họp video" và nhắc gửi cập nhật', async ({ page }) => {
    const seen = await mockCalendar(page, { [`DELETE /events/${DETAIL_ID}/meet`]: { status: 200, body: { meet: null } } });
    await page.goto(`/calendar?view=week&date=2026-11-12&event=${DETAIL_ID}`);
    const detail = page.getByRole('complementary', { name: TITLE });
    const meet = DETAIL.meet as Body;
    const join = detail.getByRole('link', { name: 'Tham gia Google Meet' });
    await expect(join).toHaveAttribute('href', meet.joinUrl as string);
    await expect(join).toHaveAttribute('target', '_blank');
    await expect(join).toHaveAttribute('rel', /noreferrer/);
    await expect(detail).toContainText(`Mã cuộc họp: ${meet.code as string}`);
    await expect(detail).toContainText(`Số quay số: ${(meet.dialIn as string[])[0]}`);
    await expect(detail).toContainText(`PIN: ${meet.pin as string}`);
    await expect(detail.getByText('Khách không có tài khoản Google có thể phải được cho vào')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-63'), fullPage: true });

    await detail.getByRole('button', { name: 'Gỡ Meet' }).click();
    const dialog = page.getByRole('dialog', { name: 'Gỡ Meet?' });
    await expect(dialog).toContainText('Người có link sẽ không vào được cuộc họp nữa.');
    expect(sent(seen, 'DELETE', `/events/${DETAIL_ID}/meet`)).toHaveLength(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-61'), fullPage: true });
    await dialog.getByRole('button', { name: 'Xác nhận gỡ' }).click();
    await expect(detail.getByText('Không có cuộc họp video')).toBeVisible();
    await expect(detail.getByText('Đã gỡ Meet. Hãy gửi cập nhật cho khách.')).toBeVisible();
    await expect(detail.getByRole('link', { name: 'Tham gia Google Meet' })).toHaveCount(0);
    expect(sent(seen, 'DELETE', `/events/${DETAIL_ID}/meet`)).toHaveLength(1);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-61-done'), fullPage: true });
  });

  test('SPEC-8/AC-64 người tổ chức xem sự kiện không có Meet thấy nút Thêm Meet; AC-60 bị giới hạn tần suất thì nhắc chờ một phút, lần sau thêm được', async ({ page }) => {
    let calls = 0;
    await mockCalendar(page, {
      detail: { status: 200, body: { ...DETAIL, meet: null, hasMeet: false } },
      // Fixture 429 MEET_RATE_LIMITED của API-03; API-08 dùng cùng mã và câu (PLAN-9 Notes TK-31).
      [`PUT /events/${DETAIL_ID}/meet`]: () => (++calls === 1 ? fixture('calendar-create.meet-rate-limited.response') : fixture('calendar-meet.response')),
    });
    await page.goto(`/calendar?view=week&date=2026-11-12&event=${DETAIL_ID}`);
    const detail = page.getByRole('complementary', { name: TITLE });
    await expect(detail.getByText('Không có cuộc họp video')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-64'), fullPage: true });

    await detail.getByRole('button', { name: 'Thêm Meet' }).click();
    await expect(detail.getByRole('alert')).toContainText('Chờ một phút rồi thử lại');
    await expect(detail.getByText('Không có cuộc họp video')).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-60'), fullPage: true });

    await detail.getByRole('button', { name: 'Thêm Meet' }).click();
    await expect(detail.getByRole('link', { name: 'Tham gia Google Meet' })).toHaveAttribute('href', (bodyOf('calendar-meet.response').meet as Body).joinUrl as string);
  });
});

test.describe('SPEC-8/F-06 xem lịch', () => {
  test('SPEC-8/AC-89 đang tải: lưới tuần hiện với skeleton, khi dữ liệu về thì sự kiện hiện', async ({ page }) => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await mockCalendar(page, { events: async () => (await gate, EVENTS) });
    await page.goto('/calendar');
    await expect(page.getByRole('heading', { name: '9/11/2026 – 15/11/2026' })).toBeVisible();
    await expect(page.locator('.cal-skeleton').first()).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-89'), fullPage: true });
    release();
    await expect(gridEvent(page, TITLE)).toBeVisible();
    await expect(page.locator('.cal-skeleton')).toHaveCount(0);
  });

  test('SPEC-8/AC-67 Chủ nhật 8/11/2026 nằm trong tuần thứ Hai 2/11 tới Chủ nhật 8/11; AC-68 Hôm nay về tuần hiện tại', async ({ page }) => {
    const seen = await mockCalendar(page, {});
    await page.goto('/calendar?view=week&date=2026-11-08');
    await expect(page.getByRole('heading', { name: '2/11/2026 – 8/11/2026' })).toBeVisible();
    await expect(page.locator('th.fc-col-header-cell').first()).toContainText('T2 2/11');
    await expect(page.locator('th.fc-col-header-cell').last()).toContainText('CN 8/11');
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-67'), fullPage: true });
    await page.getByRole('button', { name: 'Hôm nay' }).click();
    await expect(page.getByRole('heading', { name: '9/11/2026 – 15/11/2026' })).toBeVisible();
    await expect(page.locator('.fc-timegrid-now-indicator-line')).toHaveCount(1);
    const query = fixture('calendar-events.request').query!;
    expect(sent(seen, 'GET', '/events').some((r) => new URL(r.url()).searchParams.get('from') === query.from && new URL(r.url()).searchParams.get('to') === query.to)).toBe(true);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-68'), fullPage: true });
  });

  test('SPEC-8/AC-74 chọn 12/11 ở view tuần, chuyển sang ngày rồi tháng: ngày 12/11 được giữ', async ({ page }) => {
    await mockCalendar(page, { events: EVENTS });
    await page.goto('/calendar?view=week&date=2026-11-12');
    await page.getByRole('button', { name: 'Ngày', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Thứ Năm 12/11/2026' })).toBeVisible();
    await expect(gridEvent(page, TITLE)).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-74-day'), fullPage: true });
    await page.getByRole('button', { name: 'Tháng', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tháng 11/2026' })).toBeVisible();
    await expect(page.locator('td.fc-daygrid-day[data-date="2026-11-12"]')).toHaveClass(/cal-selected/);
    await expect(page).toHaveURL(/date=2026-11-12/);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-74'), fullPage: true });
  });

  test('SPEC-8/AC-90 tuần 16/11 tới 22/11 rỗng: lưới trống không có câu báo rỗng; bấm ô 10:00 thứ Ba mở form start 10:00 ngày 17/11', async ({ page }) => {
    await mockCalendar(page, { events: EVENTS_EMPTY });
    await page.goto('/calendar?view=week&date=2026-11-16');
    await expect(page.getByRole('heading', { name: '16/11/2026 – 22/11/2026' })).toBeVisible();
    await expect(page.locator('.cal-grid .fc-event')).toHaveCount(0);
    await expect(page.locator('.fc-list-empty')).toHaveCount(0);
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-90'), fullPage: true });
    await clickSlot(page, '2026-11-17', '10:00:00');
    await expect(page.locator('form.cal-form').getByLabel('Bắt đầu')).toHaveValue('2026-11-17T10:00');
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-90-form'), fullPage: true });
  });

  test('SPEC-8/AC-75 đọc lịch lỗi khi chuyển tuần: banner lỗi có Thử lại, tuần đã tải vẫn hiện; Thử lại thành công thì banner mất', async ({ page }) => {
    let failing = true;
    await mockCalendar(page, {
      events: (request) =>
        new URL(request.url()).searchParams.get('from') === '2026-11-09' ? EVENTS : failing ? { status: 503, body: { code: 'MOCK_ERROR' } } : EVENTS_EMPTY,
    });
    await page.goto('/calendar?view=week&date=2026-11-12');
    await expect(gridEvent(page, TITLE)).toBeVisible();
    await page.getByRole('button', { name: 'Sau' }).click();
    const banner = page.getByRole('alert').filter({ hasText: 'Không tải được lịch. Hãy thử lại.' });
    await expect(banner.getByRole('button', { name: 'Thử lại' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '9/11/2026 – 15/11/2026' })).toBeVisible();
    await expect(gridEvent(page, TITLE)).toBeVisible();
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-75'), fullPage: true });

    failing = false;
    await banner.getByRole('button', { name: 'Thử lại' }).click();
    await expect(page.getByRole('heading', { name: '16/11/2026 – 22/11/2026' })).toBeVisible();
    await expect(banner).toHaveCount(0);
  });
});

// PLAN-9/TK-39: hộp thoại ở chế độ tối tách khỏi nền (SPEC-8/R-28, SRC-100, SRC-101).
test.describe('SPEC-8/R-28 popup chi tiết', () => {
  const look = (locator: import('@playwright/test').Locator) =>
    locator.evaluate((element) => {
      const style = getComputedStyle(element);
      return { bg: style.backgroundColor, border: `${style.borderTopWidth} ${style.borderTopColor}`, shadow: style.boxShadow };
    });

  test('SPEC-8/AC-126 chế độ tối: popup chi tiết và hộp xác nhận hủy nền #2a2b2b, viền 1px #3a3b3b, có bóng, lớp phủ rgb(0 0 0 / 60%); chế độ sáng nền #ffffff', async ({ page }) => {
    test.skip(page.viewportSize()!.width !== 1280, 'chỉ ở 1280');
    await page.emulateMedia({ colorScheme: 'dark' });
    await mockCalendar(page, { events: () => EVENTS });
    await page.goto('/calendar?view=week&date=2026-11-12');
    await gridEvent(page, TITLE).click();
    const detail = page.getByRole('dialog', { name: 'Chi tiết sự kiện' });
    await expect(detail).toBeVisible();
    expect(await look(detail)).toMatchObject({ bg: 'rgb(42, 43, 43)', border: '1px rgb(58, 59, 59)' });
    expect((await look(detail)).shadow).not.toBe('none');
    expect(await page.locator('.dialog-overlay').first().evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0.6)');
    await page.screenshot({ path: shot(page, 'SPEC-8-AC-126-dark'), fullPage: true });
    await page.getByRole('complementary', { name: TITLE }).getByRole('button', { name: 'Hủy sự kiện' }).click();
    const confirm = page.getByRole('dialog', { name: 'Hủy sự kiện?' });
    expect((await look(confirm)).bg).toBe('rgb(42, 43, 43)');
    await page.emulateMedia({ colorScheme: 'light' });
    expect((await look(detail)).bg).toBe('rgb(255, 255, 255)');
  });
});

// PLAN-6/TK-35, SPEC-5/R-22 (SRC-151#L45): Lịch ở 375 không có hàng chọn view, chỉ nút "Tạo sự kiện" tròn nổi.
test.describe('SPEC-5/R-22 Lịch ở 375', () => {
  test.beforeEach(({}, testInfo) => test.skip(testInfo.project.name !== 'w375'));
  const noScrollX = async (page: Page) => {
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  };

  test('SPEC-5/AC-123 không hàng chọn view; nút "Tạo sự kiện" tròn nổi ở góc phải dưới; bấm thì mở form "Sự kiện mới"; AC-147 form mở thì thanh dưới và nút nổi không hiện, nút Lưu hiện trọn', async ({ page }) => {
    await mockCalendar(page, { events: () => EVENTS });
    await page.goto('/calendar?view=week&date=2026-11-12');
    await expect(page.getByRole('button', { name: 'Hôm nay' })).toBeVisible();
    await expect(page.locator('.view-row')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '☰' })).toHaveCount(0);
    const fab = page.getByRole('button', { name: 'Tạo sự kiện' });
    const box = (await fab.boundingBox())!;
    const { width, height } = page.viewportSize()!;
    expect([box.width, box.height]).toEqual([56, 56]);
    expect(await fab.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('999px');
    expect(box.x + box.width).toBe(width - 16);
    expect(box.y + box.height).toBe(height - 56 - 16);
    await noScrollX(page);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-123') });
    await fab.click();
    const form = page.getByRole('dialog', { name: 'Sự kiện mới' });
    await expect(form).toBeVisible();
    await expect(page.locator('.app-bottom-nav')).toHaveCount(0);
    await expect(page.locator('.floating-action')).toHaveCount(0);
    const save = form.getByRole('button', { name: 'Lưu' });
    await save.scrollIntoViewIfNeeded();
    const saveBox = (await save.boundingBox())!;
    expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(height);
    await page.screenshot({ path: shot(page, 'SPEC-5-AC-147-calendar') });
  });
});
