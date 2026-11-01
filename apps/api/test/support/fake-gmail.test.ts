import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { FakeGmail, type FakeMailbox } from './fake-gmail';
import { deliverMail, rawMail, seedMailAlias, seedMailHub } from './mail-fixtures';
import { createTestDatabase, type TestDatabase } from './postgres';
import { testAddress } from './accounts';

// Hình JSON của phản hồi Gmail mà test này đọc; trường nào test không đụng tới thì không khai báo.
interface MessageRef {
  id: string;
  threadId: string;
  labelIds: string[];
}
interface PayloadPart {
  partId: string;
  mimeType: string;
  filename: string;
  headers: { name: string; value: string }[];
  body: { size: number; data: string; attachmentId: string };
  parts: PayloadPart[];
}
interface HistoryEntry {
  messagesAdded: { message: MessageRef }[];
  labelsAdded: { message: MessageRef; labelIds: string[] }[];
  labelsRemoved: { message: MessageRef; labelIds: string[] }[];
}
interface GmailJson extends MessageRef {
  snippet: string;
  internalDate: string;
  raw: string;
  payload: PayloadPart;
  messages: MessageRef[];
  nextPageToken: string;
  history: HistoryEntry[];
  historyId: string;
  sendAs: { sendAsEmail: string }[];
  error: { code: number; status: string; errors: { reason: string }[] };
}

// PLAN-4/TK-01: bộ hỗ trợ test mail. Test này chạy qua HTTP thật tới máy chủ giả, giống cách client của TK-02 sẽ gọi.
const HUB = testAddress('hub-mail');
const ALIAS = testAddress('alias-a');
const OUTSIDE = testAddress('outside');
const TOKEN = 'token-hub-mail';

describe('máy chủ Gmail giả (PLAN-4/TK-01)', () => {
  const fake = new FakeGmail();
  let mailbox: FakeMailbox;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    mailbox = fake.addMailbox(HUB);
  });

  const call = (path: string, init: RequestInit = {}) =>
    fetch(`${fake.baseUrl}${path}`, { ...init, headers: { authorization: `Bearer ${TOKEN}`, ...init.headers } });
  const json = async (response: Response) => (await response.json()) as GmailJson;
  const jsonPost = (path: string, body: unknown) =>
    call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const sendRaw = (raw: string) =>
    call('/upload/gmail/v1/users/me/messages/send?uploadType=media', {
      method: 'POST',
      headers: { 'content-type': 'message/rfc822' },
      body: raw,
    });

  it('thư gửi qua máy chủ giả hiện ở history với label SENT', async () => {
    const startHistoryId = mailbox.historyId;
    const raw = rawMail({ from: ALIAS, to: [OUTSIDE], subject: 'Gui di', messageId: '<sent-1@example.invalid>' });

    const sent = await json(await sendRaw(raw));
    expect(sent.labelIds).toEqual(['SENT']);

    const history = await json(await call(`/gmail/v1/users/me/history?startHistoryId=${startHistoryId}`));
    const added = history.history.flatMap((entry) => entry.messagesAdded ?? []);
    expect(added).toHaveLength(1);
    expect(added[0].message.id).toBe(sent.id);
    expect(added[0].message.labelIds).toContain('SENT');
    expect(mailbox.sent).toHaveLength(1);
    expect(mailbox.sent[0]!.raw).toBe(raw);
  });

  it('lời gọi được đếm theo thao tác, kể cả lời gọi lỗi', async () => {
    await sendRaw(rawMail({ from: ALIAS, to: [OUTSIDE] }));
    await call('/gmail/v1/users/me/messages');
    await call('/gmail/v1/users/me/messages');
    await call('/gmail/v1/users/me/messages/khong-co?format=minimal');

    expect(fake.callCount('messages.send')).toBe(1);
    expect(fake.callCount('messages.list')).toBe(2);
    expect(fake.callCount('messages.get')).toBe(1);
    expect(fake.callCount()).toBe(4);
    expect(fake.calls.map((c) => c.status)).toEqual([200, 200, 200, 404]);
    expect(fake.calls[0]).toMatchObject({ operation: 'messages.send', method: 'POST', user: HUB, authorization: `Bearer ${TOKEN}` });
  });

  it('list lọc theo label, theo Message-ID, bỏ SPAM và TRASH, phân trang bằng pageToken', async () => {
    const a = deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS], internalDate: 1000 });
    const b = deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS], internalDate: 2000, messageId: '<find-me@example.invalid>' });
    deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS], internalDate: 3000, labelIds: ['SPAM'] });
    await sendRaw(rawMail({ from: ALIAS, to: [OUTSIDE] }));

    const inbox = await json(await call('/gmail/v1/users/me/messages?labelIds=INBOX'));
    expect(inbox.messages.map((m) => m.id)).toEqual([b.id, a.id]);
    expect(inbox.messages[0]).toEqual({ id: b.id, threadId: b.threadId });

    const sentOnly = await json(await call('/gmail/v1/users/me/messages?labelIds=SENT'));
    expect(sentOnly.messages).toHaveLength(1);

    const withoutSpam = await json(await call('/gmail/v1/users/me/messages'));
    expect(withoutSpam.messages).toHaveLength(3);
    const withSpam = await json(await call('/gmail/v1/users/me/messages?includeSpamTrash=true'));
    expect(withSpam.messages).toHaveLength(4);

    const byId = await json(await call(`/gmail/v1/users/me/messages?q=${encodeURIComponent('rfc822msgid:<find-me@example.invalid>')}`));
    expect(byId.messages.map((m) => m.id)).toEqual([b.id]);

    const page1 = await json(await call('/gmail/v1/users/me/messages?labelIds=INBOX&maxResults=1'));
    expect(page1.messages).toHaveLength(1);
    const page2 = await json(await call(`/gmail/v1/users/me/messages?labelIds=INBOX&maxResults=1&pageToken=${page1.nextPageToken}`));
    expect(page2.messages.map((m) => m.id)).toEqual([a.id]);
    expect(page2.nextPageToken).toBeUndefined();

    const none = await json(await call('/gmail/v1/users/me/messages?q=rfc822msgid:khong-co'));
    expect(none.messages).toBeUndefined();
  });

  it('get metadata chỉ trả header được hỏi, minimal và raw, full có phần thân giải mã', async () => {
    const message = deliverMail(mailbox, {
      from: OUTSIDE,
      to: [ALIAS],
      cc: [HUB],
      subject: 'Chu de',
      body: 'Noi dung thu',
      deliveredTo: [ALIAS],
      internalDate: 1_700_000_000_000,
    });

    const metadata = await json(await call(`/gmail/v1/users/me/messages/${message.id}?format=metadata&metadataHeaders=To&metadataHeaders=delivered-to`));
    expect(metadata.payload.headers.map((h) => h.name)).toEqual(['To', 'Delivered-To']);
    expect(metadata.payload.headers[0].value).toBe(ALIAS);
    expect(metadata.payload.body.data).toBeUndefined();
    expect(metadata).toMatchObject({ id: message.id, labelIds: ['INBOX', 'UNREAD'], internalDate: '1700000000000' });

    const minimal = await json(await call(`/gmail/v1/users/me/messages/${message.id}?format=minimal`));
    expect(minimal.payload).toBeUndefined();
    expect(minimal.labelIds).toEqual(['INBOX', 'UNREAD']);

    const full = await json(await call(`/gmail/v1/users/me/messages/${message.id}?format=full`));
    expect(full.snippet).toBe('Noi dung thu');
    expect(Buffer.from(full.payload.body.data, 'base64url').toString('utf8')).toBe('Noi dung thu');

    const raw = await json(await call(`/gmail/v1/users/me/messages/${message.id}?format=raw`));
    expect(Buffer.from(raw.raw, 'base64url').toString('utf8')).toBe(message.raw);

    const missing = await call('/gmail/v1/users/me/messages/khong-co');
    expect(missing.status).toBe(404);
    expect((await json(missing)).error).toMatchObject({ code: 404, status: 'NOT_FOUND' });
  });

  it('get full tách phần multipart và đánh dấu tệp đính kèm', async () => {
    const raw = [
      `From: ${OUTSIDE}`,
      `To: ${ALIAS}`,
      'Message-ID: <multi@example.invalid>',
      'Content-Type: multipart/mixed; boundary="BOUND"',
      '',
      '--BOUND',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('Xin chào', 'utf8').toString('base64'),
      '--BOUND',
      'Content-Type: application/pdf; name="a.pdf"',
      'Content-Disposition: attachment; filename="a.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('PDFDATA').toString('base64'),
      '--BOUND--',
      '',
    ].join('\r\n');
    const message = mailbox.deliver({ raw });

    const full = await json(await call(`/gmail/v1/users/me/messages/${message.id}?format=full`));
    expect(full.payload.mimeType).toBe('multipart/mixed');
    expect(full.payload.parts).toHaveLength(2);
    expect(Buffer.from(full.payload.parts[0].body.data, 'base64url').toString('utf8')).toBe('Xin chào');
    expect(full.payload.parts[1]).toMatchObject({ filename: 'a.pdf', mimeType: 'application/pdf', partId: '1' });
    expect(full.payload.parts[1].body.data).toBeUndefined();
    expect(full.payload.parts[1].body.attachmentId).toEqual(expect.any(String));
  });

  it('PLAN-4/TK-43 attachments.get trả byte của tệp đính kèm (base64url), 404 khi sai id thư hay id đính kèm, và được đếm riêng', async () => {
    const bytes = Buffer.from([0, 255, 1, 254, 80, 68, 70]);
    const raw = [
      `From: ${OUTSIDE}`,
      `To: ${ALIAS}`,
      'Message-ID: <att@example.invalid>',
      'Content-Type: multipart/mixed; boundary="BOUND"',
      '',
      '--BOUND',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Noi dung',
      '--BOUND',
      'Content-Type: application/pdf; name="a.pdf"',
      'Content-Disposition: attachment; filename="a.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      bytes.toString('base64'),
      '--BOUND--',
      '',
    ].join('\r\n');
    const message = mailbox.deliver({ raw });
    const full = await json(await call(`/gmail/v1/users/me/messages/${message.id}?format=full`));
    const attachmentId = full.payload.parts[1].body.attachmentId;

    const ok = await call(`/gmail/v1/users/me/messages/${message.id}/attachments/${encodeURIComponent(attachmentId)}`);
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { size: number; data: string };
    expect(body.size).toBe(bytes.length);
    expect(Buffer.from(body.data, 'base64url').equals(bytes)).toBe(true);
    expect(fake.callCount('messages.attachments.get')).toBe(1);

    expect((await call(`/gmail/v1/users/me/messages/${message.id}/attachments/khong-co`)).status).toBe(404);
    expect((await call(`/gmail/v1/users/me/messages/khong-co/attachments/${encodeURIComponent(attachmentId)}`)).status).toBe(404);
  });

  it('một lệnh batch lấy metadata cho nhiều thư và chỉ tính là một lời gọi', async () => {
    const ids = Array.from({ length: 20 }, (_, i) => deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS], internalDate: i }).id);
    const boundary = 'batch_test';
    const parts = [...ids, 'khong-co'].map(
      (id, i) =>
        `--${boundary}\r\nContent-Type: application/http\r\nContent-ID: <item${i}>\r\n\r\n` +
        `GET /gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=To HTTP/1.1\r\n\r\n`,
    );
    const response = await call('/batch/gmail/v1', {
      method: 'POST',
      headers: { 'content-type': `multipart/mixed; boundary=${boundary}` },
      body: `${parts.join('')}--${boundary}--\r\n`,
    });

    expect(response.status).toBe(200);
    const contentType = response.headers.get('content-type') ?? '';
    expect(contentType).toMatch(/^multipart\/mixed; boundary=/);
    const text = await response.text();
    expect(text.match(/Content-ID: <response-item\d+>/g)).toHaveLength(21);
    expect(text.match(/HTTP\/1\.1 200 OK/g)).toHaveLength(20);
    expect(text).toContain('HTTP/1.1 404 Not Found');
    expect(fake.callCount('batch')).toBe(1);
    expect(fake.calls.find((c) => c.operation === 'batch')!.batchParts).toBe(21);
    expect(fake.callCount('messages.get')).toBe(0);
  });

  it('modify đổi label và ghi labelsAdded, labelsRemoved vào history, không ghi khi không đổi gì', async () => {
    const message = deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS] });
    const since = mailbox.historyId;

    const modified = await json(await jsonPost(`/gmail/v1/users/me/messages/${message.id}/modify`, { addLabelIds: ['STARRED'], removeLabelIds: ['UNREAD'] }));
    expect(modified.labelIds.sort()).toEqual(['INBOX', 'STARRED']);
    await jsonPost(`/gmail/v1/users/me/messages/${message.id}/modify`, { addLabelIds: ['STARRED'] });

    const history = await json(await call(`/gmail/v1/users/me/history?startHistoryId=${since}&historyTypes=labelAdded&historyTypes=labelRemoved`));
    expect(history.history).toHaveLength(1);
    expect(history.history[0].labelsAdded[0]).toMatchObject({ labelIds: ['STARRED'], message: { id: message.id } });
    expect(history.history[0].labelsRemoved[0]).toMatchObject({ labelIds: ['UNREAD'] });
    expect(fake.callCount('messages.modify')).toBe(2);

    const missing = await jsonPost('/gmail/v1/users/me/messages/khong-co/modify', { addLabelIds: ['STARRED'] });
    expect(missing.status).toBe(404);
  });

  it('history lọc theo loại, phân trang và trả 404 khi startHistoryId đã bị cắt', async () => {
    const since = mailbox.historyId;
    deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS] });
    deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS] });

    const page1 = await json(await call(`/gmail/v1/users/me/history?startHistoryId=${since}&maxResults=1&historyTypes=messageAdded`));
    expect(page1.history).toHaveLength(1);
    const page2 = await json(await call(`/gmail/v1/users/me/history?startHistoryId=${since}&maxResults=1&pageToken=${page1.nextPageToken}`));
    expect(page2.history).toHaveLength(1);
    expect(page2.nextPageToken).toBeUndefined();
    expect(page2.historyId).toBe(mailbox.historyId);

    const labels = await json(await call(`/gmail/v1/users/me/history?startHistoryId=${since}&historyTypes=labelAdded`));
    expect(labels.history).toBeUndefined();

    mailbox.truncateHistory();
    const expired = await call(`/gmail/v1/users/me/history?startHistoryId=${since}`);
    expect(expired.status).toBe(404);
    expect((await json(expired)).error.status).toBe('NOT_FOUND');
  });

  it('import ghi thư với label đã cho và internalDate theo header Date khi được yêu cầu', async () => {
    const raw = rawMail({ from: OUTSIDE, to: [ALIAS], date: new Date('2024-03-04T05:06:07Z') });
    const boundary = 'imp';
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ labelIds: ['INBOX'] })}\r\n` +
      `--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n${raw}\r\n--${boundary}--`;
    const response = await call('/upload/gmail/v1/users/me/messages/import?uploadType=multipart&internalDateSource=dateHeader', {
      method: 'POST',
      headers: { 'content-type': `multipart/related; boundary=${boundary}` },
      body,
    });

    expect(response.status).toBe(200);
    const imported = await json(response);
    expect(imported.labelIds).toEqual(['INBOX']);
    const stored = mailbox.message(imported.id)!;
    expect(stored.internalDate).toBe(Date.parse('2024-03-04T05:06:07Z'));
    expect(stored.raw.trim()).toBe(raw.trim());
    expect(fake.callCount('messages.import')).toBe(1);
  });

  it('gửi dạng multipart và dạng JSON raw đều tạo thư SENT', async () => {
    const raw = rawMail({ from: ALIAS, to: [OUTSIDE] });
    const boundary = 'snd';
    const multipart = await call('/upload/gmail/v1/users/me/messages/send?uploadType=multipart', {
      method: 'POST',
      headers: { 'content-type': `multipart/related; boundary=${boundary}` },
      body: `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{}\r\n--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n${raw}\r\n--${boundary}--`,
    });
    const viaJson = await jsonPost('/gmail/v1/users/me/messages/send', { raw: Buffer.from(raw).toString('base64url') });

    expect((await json(multipart)).labelIds).toEqual(['SENT']);
    expect((await json(viaJson)).labelIds).toEqual(['SENT']);
    expect(mailbox.sent).toHaveLength(2);
  });

  it('thư gửi không có Message-ID được máy chủ giả gán một Message-ID để tìm lại trong Sent', async () => {
    const raw = ['From: ' + ALIAS, 'To: ' + OUTSIDE, 'Subject: x', '', 'body'].join('\r\n');
    const sent = await json(await sendRaw(raw));
    const header = (await json(await call(`/gmail/v1/users/me/messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`))).payload.headers;
    expect(header).toHaveLength(1);

    const found = await json(await call(`/gmail/v1/users/me/messages?labelIds=SENT&q=${encodeURIComponent(`rfc822msgid:${header[0].value}`)}`));
    expect(found.messages.map((m) => m.id)).toEqual([sent.id]);
  });

  it('đọc send-as: mặc định chỉ có địa chỉ hub, cấu hình được', async () => {
    const byDefault = await json(await call('/gmail/v1/users/me/settings/sendAs'));
    expect(byDefault.sendAs).toEqual([expect.objectContaining({ sendAsEmail: HUB, isPrimary: true })]);

    mailbox.setSendAs([{ sendAsEmail: ALIAS, displayName: 'Alias A', verificationStatus: 'accepted' }]);
    const configured = await json(await call(`/gmail/v1/users/${HUB}/settings/sendAs`));
    expect(configured.sendAs.map((s) => s.sendAsEmail)).toEqual([HUB, ALIAS]);
    expect(fake.callCount('settings.sendAs.list')).toBe(2);
  });

  it('chuỗi lỗi 429 rồi 5xx cấu hình được, mỗi lời gọi lỗi vẫn được đếm, hết chuỗi thì trả bình thường', async () => {
    fake.failNext('messages.list', { status: 429, retryAfterSeconds: 7 }, { status: 503 }, { status: 500, reason: 'backendError' });

    const first = await call('/gmail/v1/users/me/messages');
    expect(first.status).toBe(429);
    expect(first.headers.get('retry-after')).toBe('7');
    expect((await json(first)).error).toMatchObject({ code: 429, errors: [{ reason: 'rateLimitExceeded' }] });

    const second = await call('/gmail/v1/users/me/messages');
    expect(second.status).toBe(503);
    expect((await json(second)).error.errors[0].reason).toBe('backendError');

    expect((await call('/gmail/v1/users/me/messages')).status).toBe(500);
    expect((await call('/gmail/v1/users/me/messages')).status).toBe(200);
    expect(fake.callCount('messages.list')).toBe(4);
    expect(fake.calls.map((c) => c.status)).toEqual([429, 503, 500, 200]);
  });

  it('chuỗi lỗi chỉ áp cho thao tác được chọn, hoặc cho mọi thao tác khi chọn *', async () => {
    fake.failNext('messages.send', { status: 503 });
    expect((await call('/gmail/v1/users/me/messages')).status).toBe(200);
    expect((await sendRaw(rawMail({ from: ALIAS, to: [OUTSIDE] }))).status).toBe(503);
    expect(mailbox.sent).toHaveLength(0);

    fake.failNext('*', { status: 429 });
    expect((await call('/gmail/v1/users/me/settings/sendAs')).status).toBe(429);
    expect((await call('/gmail/v1/users/me/settings/sendAs')).status).toBe(200);
  });

  it('hộp thư không có thì trả 404 và me đi theo token đã gán', async () => {
    expect((await call(`/gmail/v1/users/${testAddress('khong-co')}/messages`)).status).toBe(404);

    const other = fake.addMailbox(testAddress('hub-other'), { token: 'token-other' });
    deliverMail(other, { from: OUTSIDE, to: [ALIAS] });
    fake.addMailbox(testAddress('hub-third'));
    const viaToken = await json(await fetch(`${fake.baseUrl}/gmail/v1/users/me/messages`, { headers: { authorization: 'Bearer token-other' } }));
    expect(viaToken.messages).toHaveLength(1);
    expect(fake.calls.at(-1)!.user).toBe(testAddress('hub-other'));
  });
});

describe('fixture hub, account alias và thư (PLAN-4/TK-01)', () => {
  vi.setConfig({ testTimeout: 120_000 });
  let database: TestDatabase;
  let pool: Pool;
  const fake = new FakeGmail();

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    // Migration 0004 cấp quyền cho hai role của cụm DB; test tạo nếu chưa có như app-harness.
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    await runMigrations(pool, { dir: MIGRATIONS_DIR });
  }, 600_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });
  afterEach(() => fake.reset());

  it('hub và alias trong DB khớp hộp thư của máy chủ giả, thư chứa Delivered-To', async () => {
    const hub = await seedMailHub(pool, fake);
    const alias = await seedMailAlias(pool, hub.hubId);

    const stored = await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hub.hubId]);
    expect(stored.rows[0]!.address).toBe(hub.address);
    expect(fake.mailbox(hub.address)).toBe(hub.mailbox);
    expect(alias.account.hubId).toBe(hub.hubId);

    const message = deliverMail(hub.mailbox, { from: testAddress('outside'), to: [alias.account.address], deliveredTo: [alias.account.address] });
    expect(message.raw).toContain(`Delivered-To: ${alias.account.address}`);
    expect(message.labelIds).toEqual(['INBOX', 'UNREAD']);
  });
});
