import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ThreadDetailService } from '../../src/mail/thread-detail.service';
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
    owners: Array<{ who: { id: string }; view?: 'active' | 'spam' | 'trash' | 'imported' | 'purged'; sent?: boolean }>;
  }
  // Thư có thật trong hộp thư hub giả cùng dòng chỉ mục và dòng trạng thái của từng alias sở hữu.
  const mail = async (input: Mail): Promise<void> => {
    const from = input.from ?? person('Nguoi Gui');
    if (input.raw === undefined) {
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
  const detail = async (cookie: string, threadId: string, focus?: string): Promise<Detail> => {
    const response = await get(cookie, `/threads/${threadId}${focus === undefined ? '' : `?focus=${encodeURIComponent(focus)}`}`);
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
    for (const path of ['/threads/t1', '/threads/999999', '/threads/@@', '/messages/m1/body', '/messages/999999/body', '/messages/@@/body']) {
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
    const missing = await errorShape(await get(a.cookie, '/threads/999999'));
    for (const id of ['%00', 'a%00b', 'x'.repeat(300), '..', '%2e%2e', 'm1%20', '%20m1', 'T1', 'abc%2Fdef']) {
      for (const path of [`/threads/${id}`, `/messages/${id}/body`]) expect(await errorShape(await get(a.cookie, path)), path).toEqual(missing);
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
    const missing = await errorShape(await get(a.cookie, '/threads/999999'));
    for (const focus of ['m4', 'm5', '999999', '@@', '']) {
      expect(await errorShape(await get(a.cookie, `/threads/t1?focus=${encodeURIComponent(focus)}`)), focus).toEqual(missing);
    }
    expect(await errorShape(await get(a.cookie, '/threads/t1?focus=m1&focus=m2'))).toEqual(missing);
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
    expect(messages[0]!.content).toBe('Phan van ban');

    const body = (await (await get(a.cookie, '/messages/m1/body')).json()) as Body;
    expect(body).toMatchObject({ id: 'm1', content: 'Phan van ban' });
    expect(body.attachments.map((attachment) => attachment.name)).toEqual(['bao-cao.pdf', 'anh.png']);
  });

  it('SPEC-3/R-09 Google lỗi hay chưa có client Gmail thì 503 kiểu "Try again", không bao giờ hội thoại rỗng; id không thuộc alias vẫn 404 trước đó', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    fake.failNext('messages.get', { status: 500 });
    for (const path of ['/threads/t1', '/messages/m1/body']) {
      const response = await get(a.cookie, path);
      expect(response.status, path).toBe(503);
      expect(((await response.json()) as { code: string }).code).toBe('SERVICE_UNAVAILABLE');
      fake.failNext('messages.get', { status: 500 });
    }
    setClient(undefined);
    for (const path of ['/threads/t1', '/messages/m1/body']) expect((await get(a.cookie, path)).status, path).toBe(503);
    expect((await get(a.cookie, '/threads/999999')).status).toBe(404);
  });

  it('SPEC-3/R-04 thư đã purged, thư của alias ở Trash và Spam: purged là 404, hai view còn lại vẫn mở được', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 2 * MINUTE, owners: [{ who: a, view: 'purged' }] });
    await mail({ id: 'm2', thread: 't2', internalDate: NOW - MINUTE, owners: [{ who: a, view: 'trash' }] });
    await mail({ id: 'm3', thread: 't3', internalDate: NOW, owners: [{ who: a, view: 'spam' }] });
    expect((await get(a.cookie, '/threads/t1')).status).toBe(404);
    expect((await get(a.cookie, '/messages/m1/body')).status).toBe(404);
    expect((await get(a.cookie, '/threads/t2')).status).toBe(200);
    expect((await get(a.cookie, '/messages/m3/body')).status).toBe(200);
  });

  it('SPEC-3/R-04 không phiên thì 401; phiên admin (không hộp thư) nhận 404 cùng thân với id không tồn tại, không lộ hội thoại', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    expect((await fetch(`${harness.baseUrl}/api/mail/threads/t1`)).status).toBe(401);
    const { account } = await seedAccount(pool, { role: 'admin', hubId: null, password: PASSWORD });
    const admin = await login({ account });
    const missing = await errorShape(await get(a.cookie, '/threads/999999'));
    for (const path of ['/threads/t1', '/messages/m1/body']) expect(await errorShape(await get(admin.cookie, path)), path).toEqual(missing);
  });
});
