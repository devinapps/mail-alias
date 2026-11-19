import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionStore } from '../auth/session-store';
import { uploadStrings } from '../drive/UploadPanel';
import { EventForm, eventFormStrings } from './EventForm';

import createRequest from '../../../../fixtures/calendar-create.request.json';
import createResponse from '../../../../fixtures/calendar-create.response.json';
import partialResponse from '../../../../fixtures/calendar-create.partial.response.json';
import noSendAs from '../../../../fixtures/calendar-create.no-send-as.response.json';
import driveList from '../../../../fixtures/drive-list.response.json';
import driveEmpty from '../../../../fixtures/drive-list.empty.response.json';
import uploadOpen from '../../../../fixtures/drive-upload-open.response.json';
import tooLarge from '../../../../fixtures/drive-upload-open.too-large.response.json';

// PUT tới uploadUrl đi bằng XMLHttpRequest (DSN-3/RZ-20); bản giả xong ngay.
class FakeXhr {
  status = 0;
  upload = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  send() {
    setTimeout(() => {
      this.status = 200;
      this.onload?.();
    }, 0);
  }
}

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

// PLAN-9/TK-41, SPEC-8/R-29: gắn tệp Drive trong form sự kiện.
describe('EventForm: tệp đính kèm (SPEC-8/R-29)', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const onSaved = vi.fn();
  const s = () => eventFormStrings;
  const fileItem = (id: string, name: string) => ({ ...driveList.body.items[1], id, name });
  let driveItems: unknown[] = [];
  type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response> | undefined;
  const serve = (handler: Handler = () => undefined) =>
    fetchMock.mockImplementation(async (input, init) => {
      const url = new URL(String(input), 'http://web.test');
      const custom = await handler(url, init);
      if (custom !== undefined) return custom;
      if (url.pathname === '/api/drive/items') return json(200, { ...driveList.body, items: driveItems });
      if (url.pathname === '/api/drive/uploads') return json(uploadOpen.status, uploadOpen.body);
      if (url.pathname.endsWith('/complete')) return json(200, { item: fileItem('fil_bc', 'bao-cao.xlsx') });
      if (url.pathname === '/api/calendar/events') return json(201, createResponse.body);
      return json(404, {});
    });
  const calls = (method: string, path: string) =>
    fetchMock.mock.calls.filter(([input, init]) => new URL(String(input), 'http://web.test').pathname === path && (init?.method ?? 'GET') === method);
  const show = () => render(<EventForm start="2026-11-12T10:00" timeZone={TZ} onClose={() => {}} onSaved={onSaved} />);
  const openPicker = () => fireEvent.click(screen.getByRole('button', { name: s().addFile }));
  const pickFile = async (name: string) => {
    openPicker();
    const dialog = await screen.findByRole('dialog', { name: s().addFile });
    fireEvent.click(await within(dialog).findByRole('button', { name }));
  };
  const chips = () => screen.queryAllByTestId('file-chip').map((chip) => chip.querySelector('.link-chip-name')?.textContent);
  const save = () => fireEvent.click(screen.getByRole('button', { name: s().save }));
  const titled = () => fireEvent.change(screen.getByLabelText(s().title), { target: { value: 'Họp kế hoạch' } });

  beforeEach(() => {
    fetchMock.mockReset();
    onSaved.mockReset();
    driveItems = [{ ...driveList.body.items[0] }, fileItem('fil_ag', 'Agenda.pdf')];
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
    sessionStore.reset();
    sessionStore.set(alias);
    serve();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    sessionStore.reset();
  });

  it('SPEC-8/AC-130: chọn "Agenda.pdf" trong Drive thì form có chip với nút gỡ; bấm gỡ thì chip mất', async () => {
    show();
    await pickFile('Agenda.pdf');
    expect(screen.queryByRole('dialog', { name: s().addFile })).toBeNull();
    expect(chips()).toEqual(['Agenda.pdf']);
    fireEvent.click(screen.getByRole('button', { name: s().removeFile('Agenda.pdf') }));
    expect(chips()).toEqual([]);
  });

  it('SPEC-8/AC-130: thư mục mở ra, tệp trong thư mục chọn được', async () => {
    serve((url) => (url.searchParams.get('folder') === 'fld_bc' ? json(200, { ...driveList.body, items: [fileItem('fil_in', 'Trong.pdf')] }) : undefined));
    show();
    openPicker();
    const dialog = await screen.findByRole('dialog', { name: s().addFile });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Báo cáo' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Trong.pdf' }));
    expect(chips()).toEqual(['Trong.pdf']);
  });

  it('SPEC-8/AC-131: tải "bao-cao.xlsx" 2 MB lên thư mục đang mở của Drive thì form có chip "bao-cao.xlsx"', async () => {
    show();
    openPicker();
    const dialog = await screen.findByRole('dialog', { name: s().addFile });
    await within(dialog).findByRole('button', { name: 'Agenda.pdf' });
    const file = new File([new Uint8Array(2 * 1024 * 1024)], 'bao-cao.xlsx');
    fireEvent.change(within(dialog).getByLabelText(s().uploadFile), { target: { files: [file] } });
    await vi.waitFor(() => expect(chips()).toEqual(['bao-cao.xlsx']));
    const open = calls('POST', '/api/drive/uploads');
    expect(JSON.parse(String(open[0][1]?.body))).toEqual({ parentId: 'fld_root', name: 'bao-cao.xlsx', size: 2 * 1024 * 1024 });
    expect(calls('POST', '/api/drive/uploads/ups_1/complete')).toHaveLength(1);
  });

  it('SPEC-8/AC-133: đủ 5 tệp thì nút "Thêm tệp" bị khóa; lưu gửi 5 fileId', async () => {
    driveItems = [1, 2, 3, 4, 5].map((n) => fileItem(`fil_${n}`, `tep-${n}.pdf`));
    show();
    titled();
    for (const n of [1, 2, 3, 4, 5]) await pickFile(`tep-${n}.pdf`);
    expect((screen.getByRole('button', { name: s().addFile }) as HTMLButtonElement).disabled).toBe(true);
    save();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    const body = JSON.parse(String(calls('POST', '/api/calendar/events')[0][1]?.body)) as { attachments: unknown };
    expect(body.attachments).toEqual([1, 2, 3, 4, 5].map((n) => ({ fileId: `fil_${n}` })));
  });

  it('SPEC-8/AC-140: chọn lại "Agenda.pdf" thì form vẫn một chip', async () => {
    show();
    await pickFile('Agenda.pdf');
    await pickFile('Agenda.pdf');
    expect(chips()).toEqual(['Agenda.pdf']);
  });

  it('SPEC-8/AC-141: sửa sự kiện lặp "Lần này" thì form không có phần tệp và không gửi attachments', async () => {
    const event = {
      id: 'evt_9f2c',
      title: 'Họp',
      start: '2026-11-12T10:00:00+07:00',
      end: '2026-11-12T11:00:00+07:00',
      allDay: false,
      location: null,
      description: null,
      guests: [],
      recurrence: 'RRULE:FREQ=WEEKLY;COUNT=3',
    };
    serve((url) => (url.pathname === '/api/calendar/events/evt_9f2c' ? json(200, { event: createResponse.body.event, outcome: 'sent' }) : undefined));
    render(<EventForm start="2026-11-12T10:00" timeZone={TZ} event={event} onClose={() => {}} onSaved={onSaved} />);
    expect(screen.getByRole('button', { name: s().addFile })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Lần này'));
    expect(screen.queryByRole('button', { name: s().addFile })).toBeNull();
    expect(screen.queryByText(s().files)).toBeNull();
    save();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(JSON.parse(String(calls('PATCH', '/api/calendar/events/evt_9f2c')[0][1]?.body))).not.toHaveProperty('attachments');
  });

  it('SPEC-8/AC-142: tệp quá cỡ thì hộp hiện câu lỗi của Drive, form không có chip mới, các trường giữ nguyên', async () => {
    serve((url) => (url.pathname === '/api/drive/uploads' ? json(tooLarge.status, tooLarge.body) : undefined));
    show();
    titled();
    openPicker();
    const dialog = await screen.findByRole('dialog', { name: s().addFile });
    await within(dialog).findByRole('button', { name: 'Agenda.pdf' });
    fireEvent.change(within(dialog).getByLabelText(s().uploadFile), { target: { files: [new File(['x'], 'lon.bin')] } });
    expect(await within(dialog).findByText(uploadStrings.errors.FILE_TOO_LARGE(tooLarge.body.details.max))).toBeTruthy();
    expect(chips()).toEqual([]);
    expect((screen.getByLabelText(s().title) as HTMLInputElement).value).toBe('Họp kế hoạch');
  });

  it('SPEC-8/AC-144: Drive chưa có tệp thì hộp hiện "Drive chưa có tệp nào" và vẫn có nút tải lên', async () => {
    serve((url) => (url.pathname === '/api/drive/items' ? json(driveEmpty.status, driveEmpty.body) : undefined));
    show();
    openPicker();
    const dialog = await screen.findByRole('dialog', { name: s().addFile });
    expect(await within(dialog).findByText('Drive chưa có tệp nào')).toBeTruthy();
    expect(within(dialog).getByLabelText(s().uploadFile)).toBeTruthy();
  });

  it('SPEC-8/AC-136: chia sẻ lỗi cho k@example.com thì báo kèm "Thử lại chia sẻ"; thử lại được thì báo đã chia sẻ', async () => {
    serve((url) => {
      if (url.pathname === '/api/calendar/events') return json(201, { ...createResponse.body, shareFailed: ['k@example.com'] });
      if (url.pathname === '/api/calendar/events/evt_9f2c/share-files') return json(200, { failed: [] });
    });
    show();
    titled();
    await pickFile('Agenda.pdf');
    save();
    expect(await screen.findByText('Đã lưu, nhưng chưa chia sẻ được tệp cho: k@example.com')).toBeTruthy();
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại chia sẻ' }));
    expect(await screen.findByText(s().shareDone)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử lại chia sẻ' })).toBeNull();
  });

  it('SPEC-8/AC-143: bấm "Thử lại chia sẻ" hai lần liên tiếp chỉ gửi một yêu cầu; nút khóa khi đang gửi', async () => {
    let finish: (response: Response) => void = () => {};
    serve((url) => {
      if (url.pathname === '/api/calendar/events') return json(201, { ...createResponse.body, shareFailed: ['k@example.com'] });
      if (url.pathname === '/api/calendar/events/evt_9f2c/share-files') return new Promise<Response>((resolve) => (finish = resolve));
    });
    show();
    titled();
    await pickFile('Agenda.pdf');
    save();
    const retry = await screen.findByRole('button', { name: 'Thử lại chia sẻ' });
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect((retry as HTMLButtonElement).disabled).toBe(true);
    expect(calls('POST', '/api/calendar/events/evt_9f2c/share-files')).toHaveLength(1);
    finish(json(200, { failed: ['m@example.com'] }));
    expect(await screen.findByText('Đã lưu, nhưng chưa chia sẻ được tệp cho: m@example.com')).toBeTruthy();
  });

  it('SPEC-8/AC-145: thư lỗi và chia sẻ lỗi cùng lúc thì hiện cả hai dòng, mỗi dòng một nút thử lại', async () => {
    serve((url) => (url.pathname === '/api/calendar/events' ? json(201, { ...partialResponse.body, shareFailed: ['k@example.com'] }) : undefined));
    show();
    titled();
    await pickFile('Agenda.pdf');
    save();
    expect(await screen.findByText('Đã lưu, nhưng gửi lời mời lỗi')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gửi lại' })).toBeTruthy();
    expect(screen.getByText('Đã lưu, nhưng chưa chia sẻ được tệp cho: k@example.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Thử lại chia sẻ' })).toBeTruthy();
  });

  // PLAN-9/TK-42: form sửa giữ tệp cũ (DSN-2/API-02 0.7.0 trả fileId).
  const editWithFiles = {
    id: 'evt_9f2c',
    title: 'Họp',
    start: '2026-11-12T10:00:00+07:00',
    end: '2026-11-12T11:00:00+07:00',
    allDay: false,
    location: null,
    description: null,
    guests: [{ address: 'k@example.com' }],
    recurrence: null,
    attachments: [
      { title: 'Agenda.pdf', mimeType: 'application/pdf', url: 'https://drive.google.com/file/d/1', fileId: 'f1' },
      { title: 'Ke hoach', mimeType: null, url: 'https://docs.google.com/document/d/2', fileId: 'f2' },
    ],
  };

  it('SPEC-8/AC-137: sửa sự kiện có tệp, thêm khách: form hiện sẵn chip tệp cũ và gửi lại đủ tệp', async () => {
    serve((url) => (url.pathname === '/api/calendar/events/evt_9f2c' ? json(200, { event: createResponse.body.event, outcome: 'sent' }) : undefined));
    render(<EventForm start="2026-11-12T10:00" timeZone={TZ} event={editWithFiles} onClose={() => {}} onSaved={onSaved} />);
    expect(screen.getByRole('button', { name: 'Gỡ Agenda.pdf' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gỡ Ke hoach' })).toBeTruthy();
    save();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(JSON.parse(String(calls('PATCH', '/api/calendar/events/evt_9f2c')[0][1]?.body)).attachments).toEqual([{ fileId: 'f1' }, { fileId: 'f2' }]);
  });

  it('SPEC-8/AC-138: gỡ "Agenda.pdf" khi sửa: chỉ gửi lại "Ke hoach"', async () => {
    serve((url) => (url.pathname === '/api/calendar/events/evt_9f2c' ? json(200, { event: createResponse.body.event, outcome: 'sent' }) : undefined));
    render(<EventForm start="2026-11-12T10:00" timeZone={TZ} event={editWithFiles} onClose={() => {}} onSaved={onSaved} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gỡ Agenda.pdf' }));
    save();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(JSON.parse(String(calls('PATCH', '/api/calendar/events/evt_9f2c')[0][1]?.body)).attachments).toEqual([{ fileId: 'f2' }]);
  });


  it('SPEC-8/AC-138 tệp cũ không có fileId: hiện chip và giữ bằng url khi lưu', async () => {
    serve((url) => (url.pathname === '/api/calendar/events/evt_9f2c' ? json(200, { event: createResponse.body.event, outcome: 'sent' }) : undefined));
    const event = { ...editWithFiles, attachments: [{ title: 'Cu.pdf', mimeType: null, url: 'https://drive.google.com/file/d/old', fileId: null }] };
    render(<EventForm start="2026-11-12T10:00" timeZone={TZ} event={event} onClose={() => {}} onSaved={onSaved} />);
    expect(screen.getByRole('button', { name: 'Gỡ Cu.pdf' })).toBeTruthy();
    save();
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(JSON.parse(String(calls('PATCH', '/api/calendar/events/evt_9f2c')[0][1]?.body)).attachments).toEqual([{ url: 'https://drive.google.com/file/d/old' }]);
  });

});
