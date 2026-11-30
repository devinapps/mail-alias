import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ISOLATED_OBJECT, type IsolatedObjectMeta } from '../../src/common/guards/alias-isolation.guard';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import type { GmailBatchItem, GmailListPage } from '../../src/google/gmail-mail.types';
import { AttachmentLinkService } from '../../src/mail/attachment-list';
import { MAIL_OBJECT, MailOwnershipLookup } from '../../src/mail/mail-ownership.lookup';
import { SearchService } from '../../src/mail/search.service';
import { SendService } from '../../src/mail/send.service';
import { ThreadActionsService } from '../../src/mail/thread-actions.service';
import { ThreadDetailService } from '../../src/mail/thread-detail.service';
import { ThreadMetadataService } from '../../src/mail/thread-metadata.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { type DiscoveredRoute, discoverRoutes } from '../support/routes';

vi.setConfig({ testTimeout: 180_000 });

// PLAN-4/TK-49, DSN-1/RZ-90, DSN-1/IC-05, SPEC-3/R-04: bộ cô lập alias cho mail, quét theo route và theo đối tượng.
// Job bắt buộc của release: alias A không bao giờ thấy hay đổi được đối tượng của alias B cùng hub, và mọi id không thuộc A (của B, không tồn tại, sai định dạng)
// nhận cùng một phản hồi 404. Mỗi route /api/mail và /api/files phải có mặt trong đúng một sổ dưới đây; route mới chưa phân loại làm test đỏ.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;
const MISSING = '999999';
const MALFORMED = '@@';

type Param = 'threadId' | 'messageId';
// Route nhắm thư hay hội thoại: bắt buộc @IsolatedObject đúng loại và đúng tên tham số (guard tra trước handler, kể cả với phiên admin).
const ISOLATED_ROUTES: Record<string, { param: Param; kind: string }> = {
  'GET /api/mail/threads/:threadId': { param: 'threadId', kind: MAIL_OBJECT.thread },
  'GET /api/mail/messages/:messageId/body': { param: 'messageId', kind: MAIL_OBJECT.message },
  'GET /api/mail/messages/:messageId/compose': { param: 'messageId', kind: MAIL_OBJECT.message },
  'POST /api/mail/threads/:threadId/read': { param: 'threadId', kind: MAIL_OBJECT.thread },
  'POST /api/mail/threads/:threadId/unread': { param: 'threadId', kind: MAIL_OBJECT.thread },
  'POST /api/mail/threads/:threadId/trash': { param: 'threadId', kind: MAIL_OBJECT.thread },
  'POST /api/mail/threads/:threadId/restore': { param: 'threadId', kind: MAIL_OBJECT.thread },
  'POST /api/mail/threads/:threadId/not-spam': { param: 'threadId', kind: MAIL_OBJECT.thread },
  'POST /api/mail/threads/:threadId/move-to-inbox': { param: 'threadId', kind: MAIL_OBJECT.thread },
  'POST /api/mail/messages/:messageId/attachments/:attachmentId/link': { param: 'messageId', kind: MAIL_OBJECT.message },
};
// Route nhắm đối tượng không phải thư: dịch vụ tự tra theo alias của phiên (token ký, dòng staged_file của alias) và trả 404 như id lạ; ca riêng ở dưới.
const SERVICE_SCOPED_ROUTES = [
  'POST /api/mail/undo/:undoToken',
  'PATCH /api/mail/uploads/:uploadId',
  'DELETE /api/mail/uploads/:uploadId',
  'HEAD /api/mail/uploads/:uploadId',
  'DELETE /api/mail/drafts/:draftId',
  'GET /api/files/:token',
];
// Route không nhắm id: alias lấy từ phiên server; ca riêng ở dưới (tìm, gửi trả lời, tệp tạm, danh sách).
const SESSION_SCOPED_ROUTES = ['GET /api/mail/threads', 'GET /api/mail/search', 'POST /api/mail/send', 'POST /api/mail/uploads', 'POST /api/mail/drafts',
  // PLAN-4/TK-70: chữ ký và logo lấy alias từ phiên; ca cô lập ở test/mail/signature.test.ts (SPEC-3/AC-151, AC-152).
  'GET /api/mail/signature', 'PUT /api/mail/signature', 'PUT /api/mail/signature/logo', 'GET /api/mail/signature/logo/:sha256', 'DELETE /api/mail/signature/logo'];

interface Person {
  id: string;
  address: string;
  cookie: string;
}
type View = 'active' | 'spam' | 'trash' | 'imported' | 'purged';
interface Reply {
  status: number;
  contentType: string | null;
  body: string;
}

// Handler và controller của một route (method và đường dẫn đầy đủ) để đọc metadata @IsolatedObject đặt trên chúng.
function findHandler(app: NestExpressApplication, method: string, path: string): { type: object; handler: unknown } {
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const type = wrapper.metatype as (new (...args: never[]) => object) | null;
      if (!type) continue;
      for (const name of Object.getOwnPropertyNames(type.prototype)) {
        const handler = (type.prototype as Record<string, unknown>)[name];
        if (typeof handler !== 'function') continue;
        const verb = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (verb === undefined || RequestMethod[verb] !== method) continue;
        const full = `/${[Reflect.getMetadata(PATH_METADATA, type) ?? '', Reflect.getMetadata(PATH_METADATA, handler) ?? ''].join('/').split('/').filter(Boolean).join('/')}`;
        if (full === path) return { type, handler };
      }
    }
  }
  throw new Error(`Không thấy handler ${method} ${path}`);
}

const attachmentMail = (hubAddress: string, id: string): string =>
  [
    `From: ${testAddress('nguoi-gui')}`,
    `To: ${hubAddress}`,
    'Subject: Co dinh kem',
    `Message-ID: <${id}@example.invalid>`,
    'Content-Type: multipart/mixed; boundary="OUTER"',
    '',
    '--OUTER',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Noi dung van ban',
    '--OUTER',
    'Content-Type: application/pdf; name="b.pdf"',
    'Content-Disposition: attachment; filename="b.pdf"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('PDF-CUA-B').toString('base64'),
    '--OUTER--',
    '',
  ].join('\r\n');

describe('cô lập alias cho mail: quét theo route và theo đối tượng (PLAN-4/TK-49)', () => {
  const fake = new FakeGmail();
  const tempDir = mkdtempSync(join(tmpdir(), 'mail-isolation-'));
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let routes: DiscoveredRoute[];
  let a: Person;
  let b: Person;
  let sequence = 0;
  let hubIds: string[] = [];
  // Id đối tượng của B theo từng view, và id của A đã purged: mọi id này không thuộc A.
  const foreign: Record<string, { message: string; thread: string }> = {};
  let purgedOfA: { message: string; thread: string };
  let strangerMessage: { message: string; thread: string };

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness([], { tempDir });
    pool = harness.pool;
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql'].includes(name))) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    for (const service of [ThreadActionsService, AttachmentLinkService, ThreadDetailService, SendService, ThreadMetadataService]) (harness.app.get(service) as unknown as { client: GmailMailClient }).client = client;
    // Gmail thật tìm trên cả hộp thư hub: client giả trả mọi thư của hub cho mọi chuỗi tìm, nên chỉ phần lọc phía ta ngăn thư của B.
    const searchClient = {
      listMessages: async (): Promise<GmailListPage> => ({ messages: hubIds.map((id) => ({ id, threadId: `t-${id}` })) }),
      batchGetMetadata: async (_ref: unknown, ids: readonly string[]): Promise<GmailBatchItem[]> =>
        ids.map((id) => ({ id, message: { id, threadId: `t-${id}`, snippet: `snippet ${id}`, internalDate: '0', payload: { headers: [{ name: 'Subject', value: `Tieu de ${id}` }, { name: 'From', value: 'x' }] } } })) as GmailBatchItem[],
    } as unknown as GmailMailClient;
    (harness.app.get(SearchService) as unknown as { client: GmailMailClient }).client = searchClient;
    routes = discoverRoutes(harness.app).filter((route) => route.path.startsWith('/api/mail') || route.path.startsWith('/api/files'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tempDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('TRUNCATE alias_message_state, message_index, staged_file');
    hubIds = [];
    hub = await seedMailHub(pool, fake);
    a = await login(await unique('alias-a'));
    b = await login(await unique('alias-b'));
    for (const view of ['active', 'spam', 'trash', 'imported'] as const) foreign[view] = await mail(`b-${view}`, [{ who: b, view }]);
    purgedOfA = await mail('a-purged', [{ who: a, view: 'purged' }]);
    strangerMessage = await mail('nobody', []);
  });

  const unique = async (label: string) => seedMailAlias(pool, hub.hubId, { address: testAddress(`${label}-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
  const login = async ({ account }: { account: { id: string; address: string } }): Promise<Person> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };

  // Thư nằm ở hộp thư hub (Gmail giả), chỉ mục và trạng thái của từng alias sở hữu. Id hội thoại = `t-${id}` trừ khi nêu.
  const mail = async (id: string, owners: Array<{ who: { id: string }; view?: View; sent?: boolean }>, thread = `t-${id}`): Promise<{ message: string; thread: string }> => {
    deliverMail(hub.mailbox, { id, threadId: thread, from: testAddress('nguoi-gui'), to: [hub.address], internalDate: NOW });
    hubIds.push(id);
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, thread, NOW]);
    for (const { who, view = 'active', sent = false } of owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
         VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7 / 1000.0))`,
        [who.id, id, false, sent, view, view === 'trash' ? 'active' : null, NOW],
      );
    }
    return { message: id, thread };
  };

  const call = async (who: Person | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply> => {
    const response = await fetch(`${harness.baseUrl}${path}`, {
      method,
      headers: { ...(who ? { cookie: who.cookie } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return { status: response.status, contentType: response.headers.get('content-type'), body: await response.text() };
  };
  // Cùng nội dung: mã tham chiếu ngẫu nhiên của SPEC-4/R-17 là phần duy nhất được khác nhau.
  const normalized = (reply: Reply): { status: number; contentType: string | null; code?: unknown; message?: unknown; details?: unknown; keys: string[] } => {
    const parsed = JSON.parse(reply.body) as Record<string, unknown>;
    return {
      status: reply.status,
      contentType: reply.contentType,
      code: parsed.code,
      message: String(parsed.message).replace(String(parsed.referenceId), '<ref>'),
      details: parsed.details,
      keys: Object.keys(parsed).sort(),
    };
  };

  // Toàn bộ trạng thái mail mọi alias, thứ tự cố định: so trước và sau để chứng minh "không đổi".
  const snapshot = async (): Promise<unknown> => ({
    state: (await pool.query('SELECT * FROM alias_message_state ORDER BY alias_id, gmail_message_id')).rows,
    index: (await pool.query('SELECT * FROM message_index ORDER BY id')).rows,
    staged: (await pool.query('SELECT * FROM staged_file ORDER BY id')).rows,
    ledger: (await pool.query('SELECT * FROM mail_send_ledger ORDER BY alias_id, draft_id')).rows,
  });
  const mutatingCalls = (): number => fake.calls.filter((entry) => entry.operation.includes('modify') || entry.operation.includes('send') || entry.operation.includes('import')).length;

  // Mọi thao tác nhận id thư hoặc hội thoại, dựng từ khóa route; id thay vào tham số của route.
  const request = (key: string, id: string): { method: string; path: string; body?: unknown } => {
    const [method, template] = key.split(' ') as [string, string];
    const route = ISOLATED_ROUTES[key]!;
    const path = template.replace(`:${route.param}`, id).replace(':attachmentId', '1');
    if (key.endsWith('/trash')) return { method, path, body: { view: 'inbox' } };
    if (key.endsWith('/compose')) return { method, path: `${path}?mode=forward` };
    if (key === 'GET /api/mail/threads/:threadId') return { method, path: `${path}?view=inbox` };
    return { method, path };
  };

  it('SPEC-3/AC-67 quét route: mọi route /api/mail và /api/files đã được phân loại, và mọi route nhắm thư hay hội thoại khai @IsolatedObject đúng loại và đúng tham số', () => {
    const known = new Set([...Object.keys(ISOLATED_ROUTES), ...SERVICE_SCOPED_ROUTES, ...SESSION_SCOPED_ROUTES]);
    const found = routes.map((route) => `${route.method} ${route.path}`);
    // Route mới chưa nằm trong sổ nào: phải thêm ca cô lập ở đây trước khi phát hành.
    expect(found.filter((key) => !known.has(key)), 'route chưa có ca cô lập').toEqual([]);
    // Route trong sổ mà không còn tồn tại cũng là sổ cũ lệch với mã.
    expect([...known].filter((key) => !found.includes(key)), 'sổ có route không còn').toEqual([]);

    for (const [key, expected] of Object.entries(ISOLATED_ROUTES)) {
      const meta = isolatedMeta(key);
      expect(meta, `${key} thiếu @IsolatedObject`).toEqual({ kind: expected.kind, param: expected.param } satisfies IsolatedObjectMeta);
    }
    // Route có tham số đường dẫn tên threadId hay messageId mà không nằm trong ISOLATED_ROUTES là route nhắm thư không được quét.
    expect(found.filter((key) => /:(threadId|messageId)\b/.test(key) && !(key in ISOLATED_ROUTES))).toEqual([]);
  });

  const isolatedMeta = (key: string): IsolatedObjectMeta | undefined => {
    const [method, path] = key.split(' ') as [string, string];
    const found = findHandler(harness.app, method, path);
    return (Reflect.getMetadata(ISOLATED_OBJECT, found.handler) ?? Reflect.getMetadata(ISOLATED_OBJECT, found.type)) as IsolatedObjectMeta | undefined;
  };

  it('SPEC-3/AC-67 mọi thao tác nhận id thư hay hội thoại, với thư của B ở mọi view, thư không alias nào sở hữu, thư của A đã purged, "999999" và "@@": 404 cùng nội dung, không đổi trạng thái, không lệnh ghi tới Gmail', async () => {
    const before = await snapshot();
    const writes = mutatingCalls();
    const objects: Array<[string, { message: string; thread: string }]> = [
      ...Object.entries(foreign).map(([view, ids]) => [`thư của B (${view})`, ids] as [string, { message: string; thread: string }]),
      ['thư không alias nào sở hữu', strangerMessage],
      ['thư của A đã purged', purgedOfA],
      ['id không tồn tại', { message: MISSING, thread: MISSING }],
      ['id sai định dạng', { message: MALFORMED, thread: MALFORMED }],
    ];
    for (const key of Object.keys(ISOLATED_ROUTES)) {
      const { param } = ISOLATED_ROUTES[key]!;
      const replies: Array<[string, ReturnType<typeof normalized>]> = [];
      for (const [label, ids] of objects) {
        const { method, path, body } = request(key, param === 'threadId' ? ids.thread : ids.message);
        const reply = await call(a, method, path, body);
        expect(reply.status, `${key} ${label}`).toBe(404);
        replies.push([label, normalized(reply)]);
      }
      const [first] = replies;
      for (const [label, reply] of replies) expect(reply, `${key}: ${label} khác phản hồi của ${first![0]}`).toEqual(first![1]);
    }
    expect(await snapshot()).toEqual(before);
    expect(mutatingCalls()).toBe(writes);
  });

  it('SPEC-3/AC-67 cổng tra sở hữu của guard: chỉ thư và hội thoại của chính alias là true; của B, không ai sở hữu, purged, id lạ và id sai định dạng là false', async () => {
    // Nhiều lớp phòng thủ (dịch vụ cũng tra lại) có thể che một guard hỏng, nên guard được kiểm riêng ở đây.
    const lookup = harness.app.get(MailOwnershipLookup);
    const own = await mail('a-own', [{ who: a }]);
    expect(await lookup.owns(MAIL_OBJECT.message, a.id, own.message)).toBe(true);
    expect(await lookup.owns(MAIL_OBJECT.thread, a.id, own.thread)).toBe(true);
    const others = [...Object.values(foreign), strangerMessage, purgedOfA, { message: MISSING, thread: MISSING }, { message: MALFORMED, thread: MALFORMED }];
    for (const ids of others) {
      expect(await lookup.owns(MAIL_OBJECT.message, a.id, ids.message), `message ${ids.message}`).toBe(false);
      expect(await lookup.owns(MAIL_OBJECT.thread, a.id, ids.thread), `thread ${ids.thread}`).toBe(false);
    }
    // B sở hữu thư của B nhưng không sở hữu thư của A.
    expect(await lookup.owns(MAIL_OBJECT.message, b.id, foreign.active!.message)).toBe(true);
    expect(await lookup.owns(MAIL_OBJECT.message, b.id, own.message)).toBe(false);
  });

  it('SPEC-3/AC-67 trả lời, chuyển tiếp và chuyển tiếp kèm đính kèm gốc với thư của B hay id lạ: 404 cùng nội dung, sổ gửi trống, không gọi Gmail', async () => {
    const before = await snapshot();
    const callsBefore = fake.calls.length;
    const variants: Array<Record<string, unknown>> = [{ mode: 'reply' }, { mode: 'replyAll' }, { mode: 'forward' }, { mode: 'forward', attachments: ['1'] }, {}];
    const replies: ReturnType<typeof normalized>[] = [];
    for (const target of [foreign.active!.message, foreign.spam!.message, foreign.trash!.message, foreign.imported!.message, strangerMessage.message, MISSING, MALFORMED]) {
      for (const [index, variant] of variants.entries()) {
        const { attachments, ...reply } = variant;
        const reply2 = await call(a, 'POST', '/api/mail/send', {
          idempotencyKey: `isolation-${target}-${index}`,
          to: [testAddress('nguoi-nhan')],
          subject: 'Re: x',
          bodyText: 'x',
          reply: { messageId: target, ...reply },
          ...(attachments === undefined ? {} : { forwardAttachmentIds: attachments }),
        });
        // Id sai định dạng bị DTO từ chối 400 trước khi tới guard (id không bao giờ chạm DB); mọi id hợp lệ định dạng không thuộc A là 404.
        expect(reply2.status, `${target} ${JSON.stringify(variant)}`).toBe(target === MALFORMED ? 400 : 404);
        if (target !== MALFORMED) replies.push(normalized(reply2));
      }
    }
    for (const reply of replies) expect(reply).toEqual(replies[0]);
    expect(await snapshot()).toEqual(before);
    expect(fake.calls.length).toBe(callsBefore);
  });

  it('SPEC-3/AC-67 hội thoại chung của A và B: A mở thấy đúng thư của A, đọc, chưa đọc và xóa chỉ đổi dòng của A, thư của B giữ nguyên', async () => {
    const shared = 't-shared';
    await mail('shared-a', [{ who: a }], shared);
    await mail('shared-b', [{ who: b }], shared);
    const rowsOf = async (who: Person) => (await pool.query("SELECT * FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id LIKE 'shared-%' ORDER BY gmail_message_id", [who.id])).rows;
    const bBefore = await rowsOf(b);

    // Thư của B ở cùng hội thoại: id thư của B vẫn 404 với A ở mọi route nhắm thư.
    for (const path of ['/api/mail/messages/shared-b/body', '/api/mail/messages/shared-b/compose?mode=reply', '/api/mail/messages/shared-b/attachments/1/link']) {
      const method = path.endsWith('/link') ? 'POST' : 'GET';
      expect((await call(a, method, path)).status, path).toBe(404);
    }
    const opened = await call(a, 'GET', `/api/mail/threads/${shared}?view=inbox`);
    expect(opened.status).toBe(200);
    expect(opened.body).toContain('shared-a');
    expect(opened.body).not.toContain('shared-b');

    for (const action of ['read', 'unread']) expect((await call(a, 'POST', `/api/mail/threads/${shared}/${action}`)).status, action).toBe(204);
    const trashed = await call(a, 'POST', `/api/mail/threads/${shared}/trash`, { view: 'inbox' });
    expect(trashed.status).toBe(200);
    expect((await rowsOf(a)).map((row) => row.view)).toEqual(['trash']);
    expect(await rowsOf(b)).toEqual(bBefore);
    expect((await call(a, 'POST', `/api/mail/threads/${shared}/restore`)).status).toBe(204);
    expect((await rowsOf(a)).map((row) => row.view)).toEqual(['active']);
    expect(await rowsOf(b)).toEqual(bBefore);
  });

  it('SPEC-3/AC-67 danh sách và tìm: A không thấy thư của B ở bất kỳ view nào dù hub chứa cả hai', async () => {
    await mail('a-own', [{ who: a }]);
    for (const view of ['inbox', 'sent', 'spam', 'trash', 'imported']) {
      const reply = await call(a, 'GET', `/api/mail/threads?view=${view}`);
      expect(reply.status, view).toBe(200);
      expect(reply.body, view).not.toMatch(/b-(active|spam|trash|imported)/);
    }
    const search = await call(a, 'GET', '/api/mail/search?q=x');
    expect(search.status).toBe(200);
    expect(search.body).toContain('a-own');
    expect(search.body).not.toMatch(/b-(active|spam|trash|imported)|nobody/);
  });

  it('SPEC-3/AC-67 tệp tạm: A không đọc, ghi, xóa hay đính kèm tệp tải lên của B, nhận cùng phản hồi như id lạ; xóa bản soạn của B không đụng tệp của B', async () => {
    const created = await call(b, 'POST', '/api/mail/uploads', { draftId: 'draft-b', name: 'b.txt', size: 4 });
    expect(created.status).toBe(201);
    const { uploadId } = JSON.parse(created.body) as { uploadId: string };
    const unknown = '00000000-0000-4000-8000-000000000000';
    const before = await snapshot();

    const attempts: Array<[string, (id: string) => Promise<Reply>]> = [
      ['HEAD', (id) => call(a, 'HEAD', `/api/mail/uploads/${id}`)],
      ['PATCH', (id) => call(a, 'PATCH', `/api/mail/uploads/${id}`, 'ABCD', { 'content-type': 'application/offset+octet-stream', 'upload-offset': '0' })],
      ['DELETE', (id) => call(a, 'DELETE', `/api/mail/uploads/${id}`)],
    ];
    for (const [label, attempt] of attempts) {
      const mine = await attempt(uploadId);
      const none = await attempt(unknown);
      expect(mine.status, label).toBe(404);
      expect(mine.status, label).toBe(none.status);
      if (label !== 'HEAD') expect(normalized(mine), label).toEqual(normalized(none));
    }
    expect((await call(a, 'DELETE', '/api/mail/drafts/draft-b')).status).toBe(204);
    expect(await snapshot()).toEqual(before);

    // Gửi kèm uploadId của B: không đính kèm được (409 như id lạ) và tệp của B không bị xóa hay dùng.
    const send = (id: string) => call(a, 'POST', '/api/mail/send', { idempotencyKey: `k-${id}`, to: [testAddress('nguoi-nhan')], subject: 's', bodyText: 'x', uploadIds: [id] });
    const withForeign = await send(uploadId);
    const withUnknown = await send(unknown);
    expect(withForeign.status).toBe(409);
    expect(withForeign.status).toBe(withUnknown.status);
    expect((await pool.query('SELECT count(*)::int AS n FROM staged_file WHERE alias_id = $1', [b.id])).rows[0]).toEqual({ n: 1 });
    expect((await call(b, 'HEAD', `/api/mail/uploads/${uploadId}`)).status).toBe(200);
  });

  it('SPEC-3/AC-67 link tải và Undo của B: A dùng link, token Undo hay token lạ nhận cùng 404, thư của B không đổi', async () => {
    hub.mailbox.deliver({ raw: attachmentMail(hub.address, 'b-pdf'), id: 'b-pdf', threadId: 't-b-pdf', internalDate: NOW });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, 'b-pdf', 't-b-pdf', NOW]);
    await pool.query("INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, 'b-pdf', true, false, 'active', to_timestamp($2 / 1000.0))", [b.id, NOW]);
    const minted = await call(b, 'POST', '/api/mail/messages/b-pdf/attachments/1/link');
    expect(minted.status).toBe(200);
    const { url } = JSON.parse(minted.body) as { url: string };
    expect((await call(b, 'GET', url)).body).toBe('PDF-CUA-B');

    const stolen = await call(a, 'GET', url);
    const garbage = await call(a, 'GET', '/api/files/khong-phai-token');
    expect(stolen.status).toBe(404);
    expect(normalized(stolen)).toEqual(normalized(garbage));
    expect(stolen.body).not.toContain('PDF-CUA-B');

    const trashed = await call(b, 'POST', '/api/mail/threads/t-b-pdf/trash', { view: 'inbox' });
    const { undoToken } = JSON.parse(trashed.body) as { undoToken: string };
    const before = await snapshot();
    const foreignUndo = await call(a, 'POST', `/api/mail/undo/${undoToken}`);
    const unknownUndo = await call(a, 'POST', '/api/mail/undo/khong-phai-token');
    expect(foreignUndo.status).toBe(404);
    expect(normalized(foreignUndo)).toEqual(normalized(unknownUndo));
    expect(await snapshot()).toEqual(before);
  });

  it('SPEC-3/AC-67 id cùng alias A nhưng lấy từ phiên: A không chỉ định được alias khác qua header, query hay body', async () => {
    await mail('a-own', [{ who: a }]);
    const forged = await call(a, 'GET', `/api/mail/threads?view=inbox&aliasId=${b.id}&alias=${b.address}`);
    expect(forged.status).toBe(400);
    const reply = await call(a, 'GET', '/api/mail/threads?view=inbox', undefined, { 'x-alias-id': b.id, 'x-alias': b.address });
    expect(reply.status).toBe(200);
    expect(reply.body).toContain('a-own');
    expect(reply.body).not.toMatch(/b-(active|spam|trash|imported)/);
  });
});
