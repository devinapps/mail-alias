import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailApiError, GmailMailClient } from '../../src/google/gmail-mail.client';
import { ThreadListRepository } from '../../src/mail/thread-list.repository';
import { logger, ThreadDetailService } from '../../src/mail/thread-detail.service';
import { seedAccount, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-13, DSN-1/API-61, API-62, RZ-48: mở hội thoại và thư của alias; mọi id không thuộc alias nhận cùng một 404 từ guard trước handler.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

interface Sender {
  name: string;
  address: string;
}
interface Attachment {
  id: string;
  name: string;
  size: number;
  mimeType: string;
}
interface DetailMessage {
  id: string;
  sent: boolean;
  expanded: boolean;
  internalDate: number;
  sender: Sender;
  snippet: string;
  to?: string[];
  cc?: string[];
  subject?: string;
  content?: string;
  attachments?: Attachment[];
}
interface Detail {
  threadId: string;
  messages: DetailMessage[];
}
interface Body {
  id: string;
  content: string;
  attachments: Attachment[];
}

describe('GET /api/mail/threads/{threadId} và /messages/{messageId}/body (PLAN-4/TK-13)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let service: ThreadDetailService;
  let client: GmailMailClient;
  let a: { id: string; address: string; cookie: string };
  let b: { id: string; address: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    // Harness chỉ chạy migration 0001 tới 0005 và 0009; bảng thư (0006, 0007) thêm trực tiếp vì runMigrations từ chối thứ tự đảo.
    for (const file of ['0006_import_staged.sql', '0007_mail.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    service = harness.app.get(ThreadDetailService);
    hub = await seedMailHub(pool, fake);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('TRUNCATE alias_message_state, message_index');
    sequence = 0;
    setClient(client);
    hub = await seedMailHub(pool, fake);
    a = await login(await unique('alias-a'));
    b = await login(await unique('alias-b'));
  });

  // Dịch vụ không có client Gmail trong AppModule (nối Google thuộc PLAN-3): test gắn client thật trỏ tới máy chủ Gmail giả.
  const setClient = (value: GmailMailClient | undefined) => {
    (service as unknown as { client: GmailMailClient | undefined }).client = value;
  };
  const unique = async (label: string) => seedMailAlias(pool, hub.hubId, { address: testAddress(`${label}-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
  const login = async ({ account }: { account: { id: string; address: string } }) => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };

  const person = (name: string): Sender => ({ name, address: testAddress(name.toLowerCase().replaceAll(' ', '-')) });

  interface Mail {
    id: string;
    thread: string;
    internalDate: number;
    from?: Sender;
    to?: string[];
    cc?: string[];
    subject?: string;
    body?: string;
    raw?: string;
    // Thư có trong chỉ mục nhưng Gmail không còn (mồ côi): không đưa vào hộp thư giả nên Gmail trả 404.
    ghost?: boolean;
    owners: Array<{ who: { id: string }; view?: 'active' | 'spam' | 'trash' | 'imported' | 'purged'; sent?: boolean }>;
  }
  // Thư có thật trong hộp thư hub giả cùng dòng chỉ mục và dòng trạng thái của từng alias sở hữu.
  const mail = async (input: Mail): Promise<void> => {
    const from = input.from ?? person('Nguoi Gui');
    if (input.ghost) {
      // Không có gì để giao.
    } else if (input.raw === undefined) {
      deliverMail(hub.mailbox, {
        id: input.id,
        threadId: input.thread,
        internalDate: input.internalDate,
        from: `${from.name} <${from.address}>`,
        to: input.to ?? [hub.address],
        ...(input.cc ? { cc: input.cc } : {}),
        subject: input.subject ?? `Tieu de ${input.id}`,
        body: input.body ?? `Noi dung ${input.id}`,
      });
    } else {
      hub.mailbox.deliver({ raw: input.raw, id: input.id, threadId: input.thread, internalDate: input.internalDate });
    }
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, input.id, input.thread, input.internalDate]);
    for (const { who, view = 'active', sent = false } of input.owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
         VALUES ($1, $2, true, $3, $4, $5, to_timestamp($6 / 1000.0))`,
        [who.id, input.id, sent, view, view === 'trash' ? 'active' : null, input.internalDate],
      );
    }
  };

  const get = (cookie: string, path: string) => fetch(`${harness.baseUrl}/api/mail${path}`, { headers: { cookie } });
  const detail = async (cookie: string, threadId: string, focus?: string, view = 'inbox'): Promise<Detail> => {
    const response = await get(cookie, `/threads/${threadId}?view=${view}${focus === undefined ? '' : `&focus=${encodeURIComponent(focus)}`}`);
    expect(response.status).toBe(200);
    return (await response.json()) as Detail;
  };
  // Thân lỗi bỏ phần mã tham chiếu ngẫu nhiên (SPEC-4/R-17); phần còn lại phải giống hệt giữa mọi loại id.
  const errorShape = async (response: Response) => {
    const { referenceId, message, ...rest } = (await response.json()) as { referenceId: string; message: string };
    expect(message).toContain(referenceId);
    return { status: response.status, rest, headers: response.headers.get('content-type') };
  };

  it('SPEC-3/AC-09 alias A mở thư m1 của alias B cùng hub, một id không tồn tại và id "@@": cả ba trả 404 cùng nội dung, không có nội dung thư, không lời gọi tới Gmail', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, subject: 'Bi mat cua B', body: 'Noi dung rieng cua B', owners: [{ who: b }] });

    const shapes = [];
    for (const path of ['/threads/t1?view=inbox', '/threads/999999?view=inbox', '/threads/@@?view=inbox', '/messages/m1/body', '/messages/999999/body', '/messages/@@/body']) {
      const response = await get(a.cookie, path);
      const text = await response.clone().text();
      expect(text, path).not.toContain('Bi mat cua B');
      expect(text, path).not.toContain('Noi dung rieng cua B');
      shapes.push(await errorShape(response));
    }
    for (const shape of shapes) expect(shape).toEqual({ status: 404, rest: { code: 'NOT_FOUND' }, headers: shapes[0]!.headers });
    expect(fake.callCount()).toBe(0);

    // Đối chứng: chính alias B mở được cùng hội thoại và cùng thư.
    expect((await detail(b.cookie, 't1')).messages.map((message) => message.id)).toEqual(['m1']);
    expect(((await (await get(b.cookie, '/messages/m1/body')).json()) as Body).content).toBe('Noi dung rieng cua B');
  });

  it('SPEC-3/R-04 id có byte NUL, quá dài, hay dấu chấm, gạch chéo cũng 404 cùng nội dung, không bao giờ 500', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    const missing = await errorShape(await get(a.cookie, '/threads/999999?view=inbox'));
    for (const id of ['%00', 'a%00b', 'x'.repeat(300), '..', '%2e%2e', 'm1%20', '%20m1', 'T1', 'abc%2Fdef']) {
      for (const path of [`/threads/${id}?view=inbox`, `/messages/${id}/body`]) expect(await errorShape(await get(a.cookie, path)), path).toEqual(missing);
    }
  });

  it('SPEC-3/R-04 hội thoại có thư của A và thư của B: A chỉ thấy thư của mình, từ cũ tới mới, không lộ tiêu đề, người gửi hay nội dung của thư B', async () => {
    const x = person('Xuan X');
    const y = person('Yen Y');
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 3 * MINUTE, from: x, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 2 * MINUTE, from: y, subject: 'Rieng tu cua B', body: 'Chi B duoc doc', owners: [{ who: b }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - MINUTE, from: x, owners: [{ who: a }] });

    const result = await detail(a.cookie, 't1');
    expect(result.threadId).toBe('t1');
    expect(result.messages.map((message) => message.id)).toEqual(['m1', 'm3']);
    expect(JSON.stringify(result)).not.toContain('Rieng tu cua B');
    expect(JSON.stringify(result)).not.toContain('Chi B duoc doc');
    expect(JSON.stringify(result)).not.toContain(y.address);
  });

  it('SPEC-3/R-09 thư mới nhất mở rộng đủ người gửi, To, Cc, ngày, nội dung; thư cũ hơn thu gọn chỉ có người gửi, thời gian, snippet; thư alias gửi mang cờ sent', async () => {
    const x = person('Xuan X');
    const cc = testAddress('cc-person');
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 3 * MINUTE, from: x, body: 'Thu mot', owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 2 * MINUTE, from: { name: 'Toi', address: a.address }, to: [x.address], body: 'Thu hai', owners: [{ who: a, sent: true }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - MINUTE, from: x, to: [hub.address], cc: [cc], subject: 'Chu de chung', body: 'Thu ba noi dung day du', owners: [{ who: a }] });

    // Chủ dự án quyết (SPEC-3/AC-18): ở Inbox, thư alias đã gửi còn hoạt động (m2) xen vào hội thoại cùng thư nhận.
    const { messages } = await detail(a.cookie, 't1');
    expect(messages.map((message) => [message.id, message.sent, message.expanded])).toEqual([
      ['m1', false, false],
      ['m2', true, false],
      ['m3', false, true],
    ]);
    expect(messages[0]).toMatchObject({ internalDate: NOW - 3 * MINUTE, sender: { name: 'Xuan X', address: x.address }, snippet: 'Thu mot' });
    expect(messages[0]!.content).toBeUndefined();
    expect(messages[1]!.sender).toMatchObject({ address: a.address });
    expect(messages[2]).toMatchObject({
      sender: { name: 'Xuan X', address: x.address },
      to: [hub.address],
      cc: [cc],
      subject: 'Chu de chung',
      content: 'Thu ba noi dung day du',
      attachments: [],
    });
    // Một messages.get format=full cho thư mở rộng, một lệnh batch metadata cho các thư thu gọn (DSN-1/RZ-74).
    expect([fake.callCount('messages.get'), fake.callCount('batch')]).toEqual([1, 1]);

    // Thư alias gửi mang cờ sent ở view Sent.
    const sent = (await detail(a.cookie, 't1', undefined, 'sent')).messages;
    expect(sent.map((message) => [message.id, message.sent, message.expanded])).toEqual([['m2', true, true]]);
    expect(sent[0]!.sender).toMatchObject({ address: a.address });
  });

  it('SPEC-3/R-09 focus là id của thư m1: thư m1 mở rộng, các thư khác thu gọn; focus của thư B, thư ở hội thoại khác hay id sai định dạng đều 404', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 2 * MINUTE, body: 'Thu mot', owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - MINUTE, body: 'Thu hai', owners: [{ who: a }] });
    await mail({ id: 'm4', thread: 't1', internalDate: NOW, body: 'Thu cua B', owners: [{ who: b }] });
    await mail({ id: 'm5', thread: 't2', internalDate: NOW, body: 'Hoi thoai khac', owners: [{ who: a }] });

    const focused = await detail(a.cookie, 't1', 'm1');
    expect(focused.messages.map((message) => [message.id, message.expanded])).toEqual([
      ['m1', true],
      ['m2', false],
    ]);
    expect(focused.messages[0]!.content).toBe('Thu mot');
    const missing = await errorShape(await get(a.cookie, '/threads/999999?view=inbox'));
    for (const focus of ['m4', 'm5', '999999', '@@', '']) {
      expect(await errorShape(await get(a.cookie, `/threads/t1?view=inbox&focus=${encodeURIComponent(focus)}`)), focus).toEqual(missing);
    }
    expect(await errorShape(await get(a.cookie, '/threads/t1?view=inbox&focus=m1&focus=m2'))).toEqual(missing);
  });

  const multipart = (from: Sender) =>
    [
      `From: ${from.name} <${from.address}>`,
      `To: ${hub.address}`,
      'Subject: Co dinh kem',
      'Content-Type: multipart/mixed; boundary="outer"',
      '',
      '--outer',
      'Content-Type: multipart/alternative; boundary="inner"',
      '',
      '--inner',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Phan van ban',
      '--inner',
      'Content-Type: text/html; charset=UTF-8',
      '',
      '<p>Phan html</p>',
      '--inner--',
      '--outer',
      'Content-Type: application/pdf; name="bao-cao.pdf"',
      'Content-Disposition: attachment; filename="bao-cao.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('0123456789').toString('base64'),
      '--outer',
      'Content-Type: multipart/mixed; boundary="deep"',
      '',
      '--deep',
      'Content-Type: image/png; name="anh.png"',
      'Content-Disposition: inline; filename="anh.png"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('abcdef').toString('base64'),
      '--deep--',
      '--outer--',
      '',
    ].join('\r\n');

  it('SPEC-3/R-20 đính kèm nằm ở mọi độ sâu của cấu trúc thư đều được liệt kê với id, tên, kích thước và kiểu; nội dung đính kèm không bao giờ thành nội dung thư', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, raw: multipart(person('Xuan X')), owners: [{ who: a }] });

    const { messages } = await detail(a.cookie, 't1');
    expect(messages[0]!.attachments).toEqual([
      { id: '1', name: 'bao-cao.pdf', size: 10, mimeType: 'application/pdf' },
      { id: '2.0', name: 'anh.png', size: 6, mimeType: 'image/png' },
    ]);
    expect(messages[0]!.content).toBe('<p>Phan html</p>'); // SPEC-3/R-21 1.0.0: có HTML thì hiện HTML đã làm sạch

    const body = (await (await get(a.cookie, '/messages/m1/body')).json()) as Body;
    expect(body).toMatchObject({ id: 'm1', content: '<p>Phan html</p>' });
    expect(body.attachments.map((attachment) => attachment.name)).toEqual(['bao-cao.pdf', 'anh.png']);
  });

  it('SPEC-3/R-09 Google lỗi hay chưa có client Gmail thì 503 kiểu "Try again", không bao giờ hội thoại rỗng; id không thuộc alias vẫn 404 trước đó', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    fake.failNext('messages.get', { status: 500 });
    for (const path of ['/threads/t1?view=inbox', '/messages/m1/body']) {
      const response = await get(a.cookie, path);
      expect(response.status, path).toBe(503);
      expect(((await response.json()) as { code: string }).code).toBe('SERVICE_UNAVAILABLE');
      fake.failNext('messages.get', { status: 500 });
    }
    setClient(undefined);
    for (const path of ['/threads/t1?view=inbox', '/messages/m1/body']) expect((await get(a.cookie, path)).status, path).toBe(503);
    expect((await get(a.cookie, '/threads/999999?view=inbox')).status).toBe(404);
  });

  it('SPEC-3/R-04 thư đã purged, thư của alias ở Trash và Spam: purged là 404, hai view còn lại vẫn mở được', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 2 * MINUTE, owners: [{ who: a, view: 'purged' }] });
    await mail({ id: 'm2', thread: 't2', internalDate: NOW - MINUTE, owners: [{ who: a, view: 'trash' }] });
    await mail({ id: 'm3', thread: 't3', internalDate: NOW, owners: [{ who: a, view: 'spam' }] });
    expect((await get(a.cookie, '/threads/t1?view=inbox')).status).toBe(404);
    expect((await get(a.cookie, '/messages/m1/body')).status).toBe(404);
    expect((await get(a.cookie, '/threads/t2?view=trash')).status).toBe(200);
    expect((await get(a.cookie, '/messages/m3/body')).status).toBe(200);
  });

  it('SPEC-3/R-04 không phiên thì 401; phiên admin (không hộp thư) nhận 404 cùng thân với id không tồn tại, không lộ hội thoại', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    expect((await fetch(`${harness.baseUrl}/api/mail/threads/t1?view=inbox`)).status).toBe(401);
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null, password: PASSWORD });
    const admin = await login({ account });
    const missing = await errorShape(await get(a.cookie, '/threads/999999?view=inbox'));
    for (const path of ['/threads/t1?view=inbox', '/messages/m1/body']) expect(await errorShape(await get(admin.cookie, path)), path).toEqual(missing);
  });

  // Mỗi view có thư riêng của hội thoại t1: Inbox, Sent, Trash, Spam, Imported và một thư purged (không bao giờ hiện).
  const seedAllViews = async (): Promise<void> => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 6 * MINUTE, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 5 * MINUTE, owners: [{ who: a, view: 'trash' }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - 4 * MINUTE, owners: [{ who: a, view: 'spam' }] });
    await mail({ id: 'm4', thread: 't1', internalDate: NOW - 3 * MINUTE, owners: [{ who: a, view: 'imported' }] });
    await mail({ id: 'm5', thread: 't1', internalDate: NOW - 2 * MINUTE, from: { name: 'Toi', address: a.address }, owners: [{ who: a, sent: true }] });
    await mail({ id: 'm6', thread: 't1', internalDate: NOW - MINUTE, owners: [{ who: a, view: 'purged' }] });
  };

  it('SPEC-3/R-05 phụ (chủ dự án quyết): hội thoại có thư ở Inbox, Sent, Trash, Spam, Imported và purged: mỗi view mở chỉ thấy thư của view đó (Inbox thêm thư alias đã gửi còn hoạt động; purged không bao giờ), số thẻ khớp số thư của dòng danh sách', async () => {
    await seedAllViews();
    const repository = new ThreadListRepository(pool);
    const expected = { inbox: ['m1', 'm5'], sent: ['m5'], trash: ['m2'], spam: ['m3'], imported: ['m4'] } as const;
    for (const [view, ids] of Object.entries(expected)) {
      const { messages } = await detail(a.cookie, 't1', undefined, view);
      expect(messages.map((message) => message.id), view).toEqual(ids);
      expect(messages.filter((message) => message.expanded), view).toHaveLength(1);
      const row = (await repository.page(a.id, view as keyof typeof expected)).threads.find((thread) => thread.threadId === 't1');
      // Danh sách Inbox đếm thư theo VIEW_FILTER của inbox (không có thư gửi); chi tiết Inbox thêm thư alias đã gửi còn hoạt động.
      const sentShown = view === 'inbox' ? messages.filter((message) => message.sent).length : 0;
      expect(messages.length - sentShown, view).toBe(row?.messageIds.length);
    }
  });

  it('SPEC-3/AC-18 hội thoại thư 1 nhận từ X, thư 2 alias gửi, thư 3 nhận từ X: mở ở Inbox ra đủ 3 thẻ từ cũ tới mới, chỉ thư 2 có cờ sent, thư 3 mở rộng', async () => {
    const x = person('Xuan X');
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 3 * MINUTE, from: x, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 2 * MINUTE, from: { name: 'Toi', address: a.address }, to: [x.address], owners: [{ who: a, sent: true }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - MINUTE, from: x, owners: [{ who: a }] });
    const { messages } = await detail(a.cookie, 't1', undefined, 'inbox');
    expect(messages.map((message) => [message.id, message.sent, message.expanded])).toEqual([
      ['m1', false, false],
      ['m2', true, false],
      ['m3', false, true],
    ]);
    // focus vào thư gửi (thuộc tập Inbox) mở rộng đúng thư đó.
    const focused = await detail(a.cookie, 't1', 'm2', 'inbox');
    expect(focused.messages.map((message) => [message.id, message.expanded])).toEqual([
      ['m1', false],
      ['m2', true],
      ['m3', false],
    ]);
  });

  it('SPEC-3/AC-18 phụ (chủ dự án quyết): thư alias đã gửi nhưng đã xóa (Trash) không hiện ở Inbox, thư Spam, Imported và purged cũng không; thư gửi của alias khác không bao giờ hiện', async () => {
    const x = person('Xuan X');
    const me = { name: 'Toi', address: a.address };
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 8 * MINUTE, from: x, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 7 * MINUTE, from: me, owners: [{ who: a, sent: true, view: 'trash' }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - 6 * MINUTE, from: x, owners: [{ who: a, view: 'spam' }] });
    await mail({ id: 'm4', thread: 't1', internalDate: NOW - 5 * MINUTE, from: x, owners: [{ who: a, view: 'imported' }] });
    await mail({ id: 'm5', thread: 't1', internalDate: NOW - 4 * MINUTE, from: x, owners: [{ who: a, view: 'purged' }] });
    await mail({ id: 'm6', thread: 't1', internalDate: NOW - 3 * MINUTE, from: { name: 'Nguoi B', address: b.address }, owners: [{ who: b, sent: true }] });
    await mail({ id: 'm7', thread: 't1', internalDate: NOW - 2 * MINUTE, from: me, owners: [{ who: a, sent: true }] });
    expect((await detail(a.cookie, 't1', undefined, 'inbox')).messages.map((message) => message.id)).toEqual(['m1', 'm7']);
    // focus vào thư gửi đã xóa, Spam, Imported hay thư gửi của alias khác khi mở Inbox: 404 cùng thân với id không tồn tại.
    const missing = await errorShape(await get(a.cookie, '/threads/999999?view=inbox'));
    for (const focus of ['m2', 'm3', 'm4', 'm5', 'm6']) {
      expect(await errorShape(await get(a.cookie, `/threads/t1?view=inbox&focus=${focus}`)), focus).toEqual(missing);
    }
    // Mở với view=sent ra chỉ thư gửi còn hoạt động của alias.
    expect((await detail(a.cookie, 't1', undefined, 'sent')).messages.map((message) => [message.id, message.sent])).toEqual([['m7', true]]);
    expect((await detail(b.cookie, 't1', undefined, 'sent')).messages.map((message) => message.id)).toEqual(['m6']);
  });

  it('SPEC-3/R-05 phụ (chủ dự án quyết): thư đã xóa (Trash) không hiện lại ở Inbox khi hội thoại có thư trả lời mới', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 2 * MINUTE, body: 'Da xoa', owners: [{ who: a, view: 'trash' }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - MINUTE, body: 'Tra loi moi', owners: [{ who: a }] });
    const inbox = await detail(a.cookie, 't1');
    expect(inbox.messages.map((message) => message.id)).toEqual(['m2']);
    expect(JSON.stringify(inbox)).not.toContain('Da xoa');
    expect((await detail(a.cookie, 't1', undefined, 'trash')).messages.map((message) => message.id)).toEqual(['m1']);
  });

  it('SPEC-3/R-03 phụ (chủ dự án quyết): view thiếu, sai, lặp hay truy vấn thừa đều 400 cùng thân với view sai của danh sách; hội thoại không thuộc alias vẫn 404 trước đó', async () => {
    await seedAllViews();
    const listShape = await errorShape(await get(a.cookie, '/threads?view=DRAFT'));
    expect(listShape.status).toBe(400);
    for (const query of ['', '?view=', '?view=INBOX', '?view=purged', '?view=STARRED', '?view=inbox&view=trash', '?focus=m1', '?view=inbox&x=1']) {
      expect(await errorShape(await get(a.cookie, `/threads/t1${query}`)), query).toEqual(listShape);
    }
    // Thứ tự kiểm tra: guard (404) rồi DTO (400): id lạ không bao giờ lộ bằng sự khác biệt 400 và 404.
    const missing = await errorShape(await get(a.cookie, '/threads/999999?view=inbox'));
    expect(await errorShape(await get(a.cookie, '/threads/999999'))).toEqual(missing);
  });

  it('SPEC-3/R-09 phụ (chủ dự án quyết): focus phải thuộc tập thư của view đang mở; thư ở view khác, hội thoại chỉ có thư ở view khác đều 404 cùng thân với id không tồn tại', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 2 * MINUTE, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - MINUTE, owners: [{ who: a, view: 'trash' }] });
    await mail({ id: 'm3', thread: 't2', internalDate: NOW, owners: [{ who: a, view: 'spam' }] });
    const missing = await errorShape(await get(a.cookie, '/threads/999999?view=inbox'));
    expect(await errorShape(await get(a.cookie, '/threads/t1?view=inbox&focus=m2')), 'focus ở Trash khi mở Inbox').toEqual(missing);
    expect(await errorShape(await get(a.cookie, '/threads/t2?view=inbox')), 'hội thoại chỉ có thư Spam khi mở Inbox').toEqual(missing);
    expect(await errorShape(await get(a.cookie, '/threads/t2?view=trash&focus=m3'))).toEqual(missing);
    const trash = await detail(a.cookie, 't1', 'm2', 'trash');
    expect(trash.messages.map((message) => [message.id, message.expanded])).toEqual([['m2', true]]);
  });

  const orphanWarnings = (warn: { mock: { calls: unknown[][] } }) => warn.mock.calls.filter(([object]) => 'orphanCount' in (object as object));

  it('SPEC-3/R-09 phụ (chủ dự án quyết): thư thu gọn mồ côi (Gmail 404) bị bỏ khỏi hội thoại, các thư khác vẫn mở; cảnh báo chỉ mang id thư, không địa chỉ', async () => {
    const warn = vi.spyOn(logger, 'warn');
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 3 * MINUTE, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 2 * MINUTE, ghost: true, owners: [{ who: a }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - MINUTE, owners: [{ who: a }] });
    const { messages } = await detail(a.cookie, 't1');
    expect(messages.map((message) => [message.id, message.expanded])).toEqual([
      ['m1', false],
      ['m3', true],
    ]);
    expect(orphanWarnings(warn)).toHaveLength(1);
    expect(orphanWarnings(warn)[0]![0]).toEqual({ orphanCount: 1, messageIds: ['m2'] });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('@');
    warn.mockRestore();
  });

  it('SPEC-3/R-09 phụ (chủ dự án quyết): thư mở rộng mồ côi (mới nhất hay focus) thì mở rộng chuyển sang thư còn sống mới nhất', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 3 * MINUTE, body: 'Thu mot', owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 2 * MINUTE, body: 'Thu hai', owners: [{ who: a }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - MINUTE, ghost: true, owners: [{ who: a }] });
    const latest = await detail(a.cookie, 't1');
    expect(latest.messages.map((message) => [message.id, message.expanded])).toEqual([
      ['m1', false],
      ['m2', true],
    ]);
    expect(latest.messages[1]).toMatchObject({ content: 'Thu hai', subject: 'Tieu de m2' });
    expect(latest.messages[0]!.content).toBeUndefined();

    // focus vào thư mồ côi: cũng chuyển sang thư còn sống mới nhất.
    const focused = await detail(a.cookie, 't1', 'm3');
    expect(focused.messages.map((message) => [message.id, message.expanded])).toEqual([
      ['m1', false],
      ['m2', true],
    ]);
  });

  it('SPEC-3/R-09 phụ (chủ dự án quyết): mọi thư của hội thoại đều mồ côi thì ẩn như danh sách: 404 cùng thân với id không tồn tại, không 503', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - MINUTE, ghost: true, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW, ghost: true, owners: [{ who: a }] });
    const missing = await errorShape(await get(a.cookie, '/threads/999999?view=inbox'));
    expect(await errorShape(await get(a.cookie, '/threads/t1?view=inbox'))).toEqual(missing);
    expect(await errorShape(await get(a.cookie, '/threads/t1?view=inbox&focus=m1'))).toEqual(missing);
  });

  it('SPEC-3/R-09 phụ: lỗi khác 404 của một thư thu gọn, lỗi cả lệnh batch hay lỗi thư mở rộng vẫn là 503, không bỏ thư im lặng', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 2 * MINUTE, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - MINUTE, owners: [{ who: a }] });
    const forbidden = {
      getMessageFull: (ref: Parameters<GmailMailClient['getMessageFull']>[0], id: string) => client.getMessageFull(ref, id),
      batchGetMetadata: async (_ref: unknown, ids: readonly string[]) => ids.map((id) => ({ id, error: new GmailApiError(403, 'forbidden') })),
    } as unknown as GmailMailClient;
    setClient(forbidden);
    expect((await get(a.cookie, '/threads/t1?view=inbox')).status).toBe(503);
    setClient(client);
    fake.failNext('batch', { status: 500 });
    expect((await get(a.cookie, '/threads/t1?view=inbox')).status).toBe(503);
    fake.failNext('messages.get', { status: 403 });
    expect((await get(a.cookie, '/threads/t1?view=inbox')).status).toBe(503);
    expect((await get(a.cookie, '/threads/t1?view=inbox')).status).toBe(200);
  });

  // PLAN-6/TK-28: gộp phần lịch trùng (SPEC-5/R-21, SRC-90#L18, SRC-92#L16).
  const ICS_A = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nUID:uid-a@google.com\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  const ICS_B = ICS_A.replace('uid-a', 'uid-b');
  const calendarMail = (parts: { type: string; name: string; text: string }[]) =>
    [
      `From: Nguoi Moi <moi@example.com>`,
      `To: ${hub.address}`,
      'Subject: Invitation',
      'Content-Type: multipart/mixed; boundary="outer"',
      '',
      '--outer',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Loi moi',
      ...parts.flatMap((part) => [
        '--outer',
        `Content-Type: ${part.type}; name="${part.name}"`,
        `Content-Disposition: attachment; filename="${part.name}"`,
        'Content-Transfer-Encoding: base64',
        '',
        Buffer.from(part.text).toString('base64'),
      ]),
      '--outer--',
      '',
    ].join('\r\n');
  const attachmentsOf = async (raw: string) => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, raw, owners: [{ who: a }] });
    return (await detail(a.cookie, 't1')).messages[0]!.attachments!;
  };

  it('SPEC-5/AC-105 hai phần invite.ics cùng nội dung, application/ics đứng trước text/calendar: một thẻ, giữ phần text/calendar', async () => {
    const list = await attachmentsOf(calendarMail([
      { type: 'application/ics', name: 'invite.ics', text: ICS_A },
      { type: 'text/calendar', name: 'invite.ics', text: ICS_A },
    ]));
    expect(list).toEqual([{ id: '2', name: 'invite.ics', size: ICS_A.length, mimeType: 'text/calendar' }]);
  });

  it('SPEC-5/AC-106 hai phần lịch khác tên "invite.ics" và "update.ics": hai thẻ', async () => {
    const list = await attachmentsOf(calendarMail([
      { type: 'text/calendar', name: 'invite.ics', text: ICS_A },
      { type: 'text/calendar', name: 'update.ics', text: ICS_A },
    ]));
    expect(list.map((x) => x.name)).toEqual(['invite.ics', 'update.ics']);
  });

  it('SPEC-5/AC-107 hai phần "invite.ics" cùng kích thước nhưng UID khác: hai thẻ', async () => {
    expect(ICS_A.length).toBe(ICS_B.length);
    const list = await attachmentsOf(calendarMail([
      { type: 'text/calendar', name: 'invite.ics', text: ICS_A },
      { type: 'application/ics', name: 'invite.ics', text: ICS_B },
    ]));
    expect(list).toHaveLength(2);
  });

  it('SPEC-5/AC-108 thư thường có hai phần "a.ics" loại application/octet-stream giống hệt: một thẻ', async () => {
    const list = await attachmentsOf(calendarMail([
      { type: 'application/octet-stream', name: 'a.ics', text: ICS_A },
      { type: 'application/octet-stream', name: 'a.ics', text: ICS_A },
    ]));
    expect(list.map((x) => x.name)).toEqual(['a.ics']);
  });
});
