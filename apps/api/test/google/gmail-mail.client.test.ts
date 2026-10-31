import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { GoogleAuthService, type GoogleAccessRequest } from '../../src/google/google-auth.service';
import { GoogleModule } from '../../src/google/google.module';
import { GOOGLE_FLOW } from '../../src/google/google-flow';
import { GmailApiError, GmailMailClient } from '../../src/google/gmail-mail.client';
import { ImpersonationDeniedError, ImpersonationGate } from '../../src/google/impersonation-gate';
import { GOOGLE_SCOPES } from '../../src/google/scopes';
import { TokenProvider } from '../../src/google/token-provider';
import { testAddress } from '../support/accounts';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { deliverMail, rawMail } from '../support/mail-fixtures';

// PLAN-4/TK-02, DSN-1/CMP-05, DSN-1/IC-03: client Gmail cho mail, chạy qua HTTP thật tới máy chủ Gmail giả của TK-01.
const HUB = testAddress('hub-mail');
const ALIAS = testAddress('alias-a');
const OUTSIDE = testAddress('outside');
const SERVICE_ACCOUNT = ['backend', 'proj-1.iam.gserviceaccount.com'].join('@');
const HUB_REF = { flow: GOOGLE_FLOW.hub, mailbox: HUB } as const;

// Nguồn token thay thế: mỗi lần xin trả một token mới và ghi lại yêu cầu, để phát hiện client giữ token lại.
class RotatingTokens {
  readonly requests: GoogleAccessRequest[] = [];
  issued: string[] = [];

  async getAccessToken(request: GoogleAccessRequest): Promise<string> {
    this.requests.push(request);
    const token = `rotating-token-${this.issued.length + 1}`;
    this.issued.push(token);
    return token;
  }
}

// Mọi giá trị chuỗi nằm trong đồ thị đối tượng của `root`, không đi vào `skip`.
function stringsOf(root: unknown, skip: unknown, seen = new Set<unknown>()): string[] {
  if (typeof root === 'string') return [root];
  if (typeof root !== 'object' || root === null || root === skip || seen.has(root)) return [];
  seen.add(root);
  const values = root instanceof Map || root instanceof Set ? [...root.values()] : Object.values(root);
  return values.flatMap((value) => stringsOf(value, skip, seen));
}

describe('client Gmail cho mail (PLAN-4/TK-02)', () => {
  const fake = new FakeGmail();
  let mailbox: FakeMailbox;
  let tokens: RotatingTokens;
  let client: GmailMailClient;

  beforeAll(async () => fake.start());
  afterAll(async () => fake.stop());
  beforeEach(() => {
    fake.reset();
    mailbox = fake.addMailbox(HUB);
    tokens = new RotatingTokens();
    client = new GmailMailClient(tokens, { baseUrl: fake.baseUrl });
  });

  const deliverMany = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS], subject: `Thu ${index}`, messageId: `<m${index}@example.invalid>` }),
    );

  it('gửi đúng một lệnh batch cho 20 thư, trả từng thư theo thứ tự đã hỏi', async () => {
    const messages = deliverMany(20);
    const ids = messages.map((message) => message.id);

    const results = await client.batchGetMetadata(HUB_REF, ids, ['From', 'Subject']);

    expect(fake.callCount('batch')).toBe(1);
    expect(fake.callCount('messages.get')).toBe(0);
    expect(fake.callCount()).toBe(1);
    expect(fake.calls[0]!.batchParts).toBe(20);
    expect(results.map((item) => item.id)).toEqual(ids);
    results.forEach((item, index) => {
      if (!('message' in item)) throw new Error(`thư ${index} lỗi`);
      const headers = item.message.payload?.headers ?? [];
      expect(headers.map((header) => header.name)).toEqual(['From', 'Subject']);
      expect(headers.find((header) => header.name === 'Subject')?.value).toBe(`Thu ${index}`);
      expect(item.message.labelIds).toEqual(['INBOX', 'UNREAD']);
    });
  });

  it('không lưu token: mỗi lời gọi xin token mới, header Authorization khác nhau, trạng thái client không chứa token', async () => {
    const [first] = deliverMany(2);

    await client.getMessageMetadata(HUB_REF, first!.id);
    await client.getMessageMetadata(HUB_REF, first!.id);
    await client.batchGetMetadata(HUB_REF, [first!.id]);

    expect(tokens.requests).toHaveLength(3);
    expect(fake.calls.map((call) => call.authorization)).toEqual(tokens.issued.map((token) => `Bearer ${token}`));
    expect(new Set(fake.calls.map((call) => call.authorization)).size).toBe(3);
    for (const request of tokens.requests) {
      expect(request).toEqual({ flow: GOOGLE_FLOW.hub, mailbox: HUB, scope: GOOGLE_SCOPES.gmail_modify });
    }
    // Đọc lại trạng thái của client (trừ nguồn token được tiêm vào): không chuỗi nào chứa token đã cấp.
    const held = stringsOf(client, tokens).join('\n');
    for (const token of tokens.issued) expect(held).not.toContain(token);
  });

  it('list trả id, threadId theo label và phân trang bằng nextPageToken', async () => {
    const messages = deliverMany(3);
    deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS], labelIds: ['SPAM'] });

    const page1 = await client.listMessages(HUB_REF, { labelIds: ['INBOX'], maxResults: 2 });
    const page2 = await client.listMessages(HUB_REF, { labelIds: ['INBOX'], maxResults: 2, pageToken: page1.nextPageToken });

    expect(page1.messages).toHaveLength(2);
    expect(page1.nextPageToken).toBeDefined();
    expect(page2.messages).toHaveLength(1);
    expect(page2.nextPageToken).toBeUndefined();
    const listed = [...page1.messages, ...page2.messages].map((message) => message.id);
    expect(new Set(listed)).toEqual(new Set(messages.map((message) => message.id)));
    const listCall = fake.calls[0]!;
    expect(listCall.path).toContain('/gmail/v1/users/me/messages?');
    expect(listCall.path).toContain('labelIds=INBOX');
  });

  it('list không có thư trả mảng rỗng', async () => {
    const page = await client.listMessages(HUB_REF, { labelIds: ['INBOX'] });
    expect(page.messages).toEqual([]);
    expect(page.nextPageToken).toBeUndefined();
  });

  it('get metadata chỉ trả header đã chọn, get full trả payload kèm thân thư', async () => {
    const [message] = deliverMany(1);

    const metadata = await client.getMessageMetadata(HUB_REF, message!.id, ['Subject']);
    const full = await client.getMessageFull(HUB_REF, message!.id);

    expect(metadata.id).toBe(message!.id);
    expect(metadata.payload?.headers?.map((header) => header.name)).toEqual(['Subject']);
    expect(metadata.payload?.body?.data).toBeUndefined();
    expect(full.payload?.mimeType).toBe('text/plain');
    expect(Buffer.from(full.payload?.body?.data ?? '', 'base64url').toString('utf8')).toBe('Noi dung');
    expect(fake.calls.map((call) => call.path.match(/format=(\w+)/)?.[1])).toEqual(['metadata', 'full']);
  });

  it('batch: thư không tồn tại thành lỗi có kiểu của riêng nó, các thư khác vẫn trả về', async () => {
    const [message] = deliverMany(1);

    const results = await client.batchGetMetadata(HUB_REF, [message!.id, 'khong-co']);

    expect(fake.callCount('batch')).toBe(1);
    expect('message' in results[0]!).toBe(true);
    const failed = results[1]!;
    if (!('error' in failed)) throw new Error('mong đợi lỗi');
    expect(failed.id).toBe('khong-co');
    expect(failed.error).toBeInstanceOf(GmailApiError);
    expect(failed.error.status).toBe(404);
    expect(failed.error.reason).toBe('notFound');
  });

  it('batch rỗng không gọi Google; quá 100 thư tách thành nhiều lệnh batch', async () => {
    expect(await client.batchGetMetadata(HUB_REF, [])).toEqual([]);
    expect(fake.callCount()).toBe(0);
    expect(tokens.requests).toHaveLength(0);

    const ids = deliverMany(101).map((message) => message.id);
    const results = await client.batchGetMetadata(HUB_REF, ids);

    expect(fake.callCount('batch')).toBe(2);
    expect(fake.calls.map((call) => call.batchParts)).toEqual([100, 1]);
    expect(results.map((item) => item.id)).toEqual(ids);
  });

  it('history trả bản ghi từ mốc đã cho và historyId mới; mốc đã bị cắt thành lỗi 404 có kiểu', async () => {
    const [message] = deliverMany(1);
    const start = mailbox.historyId;
    await client.modifyMessage(HUB_REF, message!.id, { addLabelIds: ['STARRED'], removeLabelIds: ['UNREAD'] });

    const page = await client.listHistory(HUB_REF, { startHistoryId: start, historyTypes: ['labelAdded', 'labelRemoved'] });

    expect(page.history).toHaveLength(1);
    expect(page.history?.[0]?.labelsAdded?.[0]?.labelIds).toEqual(['STARRED']);
    expect(page.history?.[0]?.labelsRemoved?.[0]?.labelIds).toEqual(['UNREAD']);
    expect(page.historyId).toBe(mailbox.historyId);

    mailbox.truncateHistory();
    await expect(client.listHistory(HUB_REF, { startHistoryId: start })).rejects.toMatchObject({ status: 404, reason: 'notFound' });
  });

  it('modify gắn và gỡ label trên Gmail', async () => {
    const [message] = deliverMany(1);

    const result = await client.modifyMessage(HUB_REF, message!.id, { addLabelIds: ['TRASH'], removeLabelIds: ['INBOX'] });

    expect(result.labelIds).toEqual(['UNREAD', 'TRASH']);
    expect(mailbox.message(message!.id)?.labelIds).toEqual(['UNREAD', 'TRASH']);
  });

  it('gửi dạng upload: thư thô tới nguyên vẹn (byte UTF-8) và có label SENT, giữ threadId khi có', async () => {
    const raw = rawMail({ from: HUB, to: [OUTSIDE], subject: 'Tieu de', body: 'Nguyễn Văn Á gửi lời chào' });

    const sent = await client.sendMessage(HUB_REF, raw, { threadId: 'thread-1' });

    expect(sent.labelIds).toEqual(['SENT']);
    expect(sent.threadId).toBe('thread-1');
    expect(mailbox.sent).toHaveLength(1);
    expect(mailbox.sent[0]!.raw).toBe(raw);
    expect(fake.calls[0]!.path).toContain('/upload/gmail/v1/users/me/messages/send');
    expect(fake.calls[0]!.path).toContain('uploadType=multipart');
  });

  it('import chép thư vào hộp thư với label và ngày theo header Date', async () => {
    const raw = rawMail({ from: OUTSIDE, to: [ALIAS], date: new Date('2020-05-06T07:08:09Z') });

    const imported = await client.importMessage(HUB_REF, raw, { labelIds: ['INBOX', 'UNREAD'], internalDateSource: 'dateHeader' });

    const stored = mailbox.message(imported.id)!;
    expect(stored.labelIds).toEqual(['INBOX', 'UNREAD']);
    expect(stored.internalDate).toBe(Date.parse('2020-05-06T07:08:09Z'));
    expect(stored.raw).toContain(raw);
    expect(mailbox.sent).toHaveLength(0);
    expect(fake.calls[0]!.path).toContain('/upload/gmail/v1/users/me/messages/import');
    expect(fake.calls[0]!.path).toContain('internalDateSource=dateHeader');
  });

  it('đọc send-as trả các địa chỉ gửi của hub', async () => {
    mailbox.setSendAs([{ sendAsEmail: ALIAS, displayName: 'Alias A', verificationStatus: 'accepted' }]);

    const entries = await client.listSendAs(HUB_REF);

    expect(entries.map((entry) => entry.sendAsEmail)).toEqual([HUB, ALIAS]);
    expect(entries[1]!.displayName).toBe('Alias A');
  });

  it('tìm thư theo Message-ID chỉ trong Sent, có hoặc không có dấu ngoặc nhọn', async () => {
    const inSent = deliverMail(mailbox, { from: ALIAS, to: [OUTSIDE], messageId: '<abc@example.invalid>', labelIds: ['SENT'] });
    deliverMail(mailbox, { from: OUTSIDE, to: [ALIAS], messageId: '<abc@example.invalid>', labelIds: ['INBOX'] });
    deliverMail(mailbox, { from: ALIAS, to: [OUTSIDE], messageId: '<khac@example.invalid>', labelIds: ['SENT'] });

    const withBrackets = await client.findSentByMessageId(HUB_REF, '<abc@example.invalid>');
    const bare = await client.findSentByMessageId(HUB_REF, 'abc@example.invalid');
    const none = await client.findSentByMessageId(HUB_REF, '<khong-co@example.invalid>');

    expect(withBrackets.map((message) => message.id)).toEqual([inSent.id]);
    expect(bare.map((message) => message.id)).toEqual([inSent.id]);
    expect(none).toEqual([]);
    expect(fake.calls[0]!.path).toContain('labelIds=SENT');
    expect(decodeURIComponent(fake.calls[0]!.path)).toContain('q=rfc822msgid:abc@example.invalid');
  });

  it('Message-ID có khoảng trắng hoặc ký tự phá cú pháp q bị từ chối trước khi gọi Google', async () => {
    for (const bad of ['', 'a b', 'a) OR (to:x', '"a"', 'a\r\nb']) {
      await expect(client.findSentByMessageId(HUB_REF, bad)).rejects.toThrow(RangeError);
    }
    expect(fake.callCount()).toBe(0);
    expect(tokens.requests).toHaveLength(0);
  });

  it('lỗi Google trả dạng có kiểu (status, reason), không mang message của Google, không phân loại lỗi hub', async () => {
    fake.failNext('messages.list', { status: 403, reason: 'forbidden', message: 'bí mật của Google' });
    fake.failNext('messages.get', { status: 429, retryAfterSeconds: 7 });
    fake.failNext('messages.modify', { status: 503 });

    const forbidden = await client.listMessages(HUB_REF, {}).catch((error: unknown) => error);
    const limited = await client.getMessageFull(HUB_REF, 'x').catch((error: unknown) => error);
    const unavailable = await client.modifyMessage(HUB_REF, 'x', { addLabelIds: ['STARRED'] }).catch((error: unknown) => error);

    expect(forbidden).toBeInstanceOf(GmailApiError);
    expect(forbidden).toMatchObject({ status: 403, reason: 'forbidden' });
    expect((forbidden as GmailApiError).message).not.toContain('bí mật');
    expect(limited).toMatchObject({ status: 429, reason: 'rateLimitExceeded', retryAfterSeconds: 7 });
    expect(unavailable).toMatchObject({ status: 503, reason: 'backendError' });
    expect(forbidden).not.toHaveProperty('cause');
    for (const error of [forbidden, limited, unavailable]) {
      expect(Object.keys(error as object)).not.toContain('hub');
      expect(error).not.toBeInstanceOf(ImpersonationDeniedError);
    }
  });

  it('batch hỏng cả lệnh thành lỗi có kiểu; lỗi mạng và hết hạn có status 0', async () => {
    const [message] = deliverMany(1);
    fake.failNext('batch', { status: 503 });
    await expect(client.batchGetMetadata(HUB_REF, [message!.id])).rejects.toMatchObject({ status: 503, reason: 'backendError' });

    const offline = new GmailMailClient(tokens, { baseUrl: 'http://127.0.0.1:1' });
    await expect(offline.listMessages(HUB_REF, {})).rejects.toMatchObject({ status: 0, reason: 'network_error' });

    const timedOut = new GmailMailClient(tokens, {
      baseUrl: fake.baseUrl,
      fetch: async () => {
        throw new DOMException('hết hạn', 'TimeoutError');
      },
    });
    await expect(timedOut.listMessages(HUB_REF, {})).rejects.toMatchObject({ status: 0, reason: 'timeout' });
  });

  it('đi qua cổng mạo danh thật: scope gmail.modify, từ chối nguyên vẹn khi hộp thư ngoài allowlist và không gọi Gmail', async () => {
    const scopes: string[] = [];
    const tokenFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = String(init?.body ?? '');
      if (url.endsWith(':signJwt')) {
        const claims = JSON.parse((JSON.parse(body) as { payload: string }).payload) as { sub: string; scope: string };
        scopes.push(claims.scope);
        return Response.json({ signedJwt: `jwt.${claims.sub}` });
      }
      return Response.json({ access_token: 'chain-token', expires_in: 3600 });
    };
    const logger = createLogger();
    const gate = new ImpersonationGate({
      logger,
      hubAddresses: () => [HUB],
      directoryAdmin: testAddress('dir-admin'),
      probeMailboxes: [],
      linkedMailboxes: [],
    });
    const provider = new TokenProvider({ serviceAccount: SERVICE_ACCOUNT, federatedToken: async () => 'federated', logger, fetch: tokenFetch });
    const chained = new GmailMailClient(new GoogleAuthService(gate, provider), { baseUrl: fake.baseUrl });

    const page = await chained.listMessages(HUB_REF, {});
    expect(page.messages).toEqual([]);
    expect(scopes).toEqual([GOOGLE_SCOPES.gmail_modify]);
    expect(fake.calls[0]!.authorization).toBe('Bearer chain-token');

    fake.calls.length = 0;
    await expect(chained.listMessages({ flow: GOOGLE_FLOW.hub, mailbox: OUTSIDE }, {})).rejects.toBeInstanceOf(ImpersonationDeniedError);
    expect(fake.callCount()).toBe(0);
  });
});

describe('GoogleModule cung cấp client Gmail cho mail (PLAN-4/TK-02)', () => {
  it('resolve được GmailMailClient từ GoogleModule, cùng một instance mỗi lần, dùng GoogleAuthService của module', async () => {
    const app = await NestFactory.createApplicationContext(
      GoogleModule.register({
        serviceAccount: SERVICE_ACCOUNT,
        federatedToken: async () => 'federated',
        hubAddresses: () => [HUB],
        directoryAdmin: testAddress('dir-admin'),
        probeMailboxes: [],
        linkedMailboxes: [],
      }),
      { logger: false },
    );
    try {
      const first = app.get(GmailMailClient);
      expect(first).toBeInstanceOf(GmailMailClient);
      expect(app.get(GmailMailClient)).toBe(first);
      // Đi qua cổng mạo danh của module: hộp thư ngoài danh sách bị từ chối trước mọi cuộc gọi mạng.
      await expect(first.listMessages({ flow: GOOGLE_FLOW.hub, mailbox: OUTSIDE }, {})).rejects.toBeInstanceOf(ImpersonationDeniedError);
      // Provider hiện có vẫn còn.
      expect(app.get(GoogleAuthService)).toBeInstanceOf(GoogleAuthService);
      expect(app.get(ImpersonationGate)).toBeInstanceOf(ImpersonationGate);
    } finally {
      await app.close();
    }
  });
});
