import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ThreadActionsService } from '../../src/mail/thread-actions.service';
import { ThreadListRepository } from '../../src/mail/thread-list.repository';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { discoverRoutes } from '../support/routes';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-25, DSN-1/API-65, API-66, API-67, RZ-61: xóa, Restore, Undo ở mức hội thoại, chỉ thư của alias ở view hiện tại.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
type View = 'active' | 'spam' | 'trash' | 'imported' | 'purged';
type ViewName = 'inbox' | 'sent' | 'spam' | 'trash' | 'imported';

describe('POST trash, restore, undo (PLAN-4/TK-25)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let lists: ThreadListRepository;
  let a: { id: string; address: string; cookie: string };
  let b: { id: string; address: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    // AppModule có client Gmail thật (PLAN-3): gắn client trỏ máy chủ Gmail giả để cả bước label chạy.
    (harness.app.get(ThreadActionsService) as unknown as { client: GmailMailClient }).client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    lists = new ThreadListRepository(pool);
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
    hub = await seedMailHub(pool, fake);
    a = await login(await unique('alias-a'));
    b = await login(await unique('alias-b'));
  });
  afterEach(() => vi.useRealTimers());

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

  interface Mail {
    id: string;
    thread: string;
    internalDate?: number;
    owners: Array<{ who: { id: string }; sent?: boolean; view?: View; before?: 'active' | 'spam' }>;
  }
  const mail = async (input: Mail): Promise<void> => {
    deliverMail(hub.mailbox, { id: input.id, threadId: input.thread, from: testAddress('nguoi-gui'), to: [hub.address] });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, input.id, input.thread, input.internalDate ?? NOW]);
    for (const { who, sent = false, view = 'active', before = 'active' } of input.owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
         VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7 / 1000.0))`,
        [who.id, input.id, sent, sent, view, view === 'trash' ? before : null, NOW - MINUTE],
      );
    }
  };

  const post = (who: { cookie: string }, path: string, body?: unknown) =>
    fetch(`${harness.baseUrl}/api/mail/${path}`, {
      method: 'POST',
      headers: { cookie: who.cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const trash = (who: { cookie: string }, threadId: string, view: ViewName) => post(who, `threads/${threadId}/trash`, { view });
  const restore = (who: { cookie: string }, threadId: string) => post(who, `threads/${threadId}/restore`);
  const undoToken = async (response: Response): Promise<string> => {
    expect(response.status).toBe(200);
    return ((await response.json()) as { undoToken: string }).undoToken;
  };
  const views = async (who: { id: string }): Promise<Record<string, View>> => {
    const { rows } = await pool.query<{ id: string; view: View }>('SELECT gmail_message_id AS id, view FROM alias_message_state WHERE alias_id = $1 ORDER BY 1', [who.id]);
    return Object.fromEntries(rows.map((row) => [row.id, row.view]));
  };
  const listed = async (who: { id: string }, view: ViewName) => (await lists.page(who.id, view)).threads.map((thread) => thread.threadId);

  it('SPEC-3/AC-33 xóa từ Inbox rồi Undo đưa lại vào Inbox; xóa lần nữa rồi Restore từ Trash đưa về Inbox', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: a }] });
    const token = await undoToken(await trash(a, 't1', 'inbox'));
    expect(await views(a)).toEqual({ m1: 'trash' });
    expect(await listed(a, 'inbox')).toEqual([]);
    expect(await listed(a, 'trash')).toEqual(['t1']);

    expect((await post(a, `undo/${token}`)).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'active' });
    expect(await listed(a, 'inbox')).toEqual(['t1']);

    await undoToken(await trash(a, 't1', 'inbox'));
    expect(await listed(a, 'trash')).toEqual(['t1']);
    const restored = await restore(a, 't1');
    expect(restored.status).toBe(204);
    expect(await restored.text()).toBe('');
    expect(await listed(a, 'inbox')).toEqual(['t1']);
    expect(await listed(a, 'trash')).toEqual([]);
  });

  it('SPEC-3/AC-34 thư ở Spam: xóa rồi Restore về Spam, không về Inbox; Undo cũng về Spam', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: a, view: 'spam' }] });
    const token = await undoToken(await trash(a, 't1', 'spam'));
    expect(await views(a)).toEqual({ m1: 'trash' });
    expect((await restore(a, 't1')).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'spam' });
    expect(await listed(a, 'inbox')).toEqual([]);

    // Token của lần xóa cũ không còn thư nào ở Trash để hoàn tác sau Restore.
    expect((await post(a, `undo/${token}`)).status).toBe(404);
    const second = await undoToken(await trash(a, 't1', 'spam'));
    expect((await post(a, `undo/${second}`)).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'spam' });
  });

  it('SPEC-3/AC-35 A xóa hội thoại có thư của A và B cùng hub: thư của B vẫn ở view của B', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: a }, { who: b }] });
    await mail({ id: 'm2', thread: 't1', owners: [{ who: a }] });
    await undoToken(await trash(a, 't1', 'inbox'));
    expect(await views(a)).toEqual({ m1: 'trash', m2: 'trash' });
    expect(await views(b)).toEqual({ m1: 'active' });
    expect(await listed(b, 'inbox')).toEqual(['t1']);
  });

  it('SPEC-3/AC-87 hội thoại 3 thư ở Inbox: một lần xóa đưa cả 3 thư vào Trash cùng lúc, cùng entered_view_at', async () => {
    for (const id of ['m1', 'm2', 'm3']) await mail({ id, thread: 't1', owners: [{ who: a }] });
    await undoToken(await trash(a, 't1', 'inbox'));
    expect(await views(a)).toEqual({ m1: 'trash', m2: 'trash', m3: 'trash' });
    const { rows } = await pool.query<{ n: string }>("SELECT count(DISTINCT entered_view_at) AS n FROM alias_message_state WHERE alias_id = $1 AND view = 'trash' AND view_before_trash = 'active'", [a.id]);
    expect(rows[0]?.n).toBe('1');
    expect((await restore(a, 't1')).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'active', m2: 'active', m3: 'active' });
  });

  it('SPEC-3/AC-12 thư tới A và B chưa đọc: A mở rồi xóa, B vẫn thấy chưa đọc trong Inbox của B', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: a }, { who: b }] });
    await pool.query('UPDATE alias_message_state SET read = false');
    expect((await post(a, 'threads/t1/read')).status).toBe(204);
    await undoToken(await trash(a, 't1', 'inbox'));
    const page = await lists.page(b.id, 'inbox');
    expect(page.threads.map((thread) => [thread.threadId, thread.unread])).toEqual([['t1', true]]);
    const { rows } = await pool.query<{ read: boolean }>('SELECT read FROM alias_message_state WHERE alias_id = $1', [b.id]);
    expect(rows).toEqual([{ read: false }]);
  });

  it('SPEC-3/AC-131 xóa H từ Inbox: m1, m2 vào Trash, m3 (đã gửi) vẫn ở Sent; xóa H từ Sent: m3 vào Trash', async () => {
    await mail({ id: 'm1', thread: 'H', owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 'H', owners: [{ who: a }] });
    await mail({ id: 'm3', thread: 'H', owners: [{ who: a, sent: true }] });
    await undoToken(await trash(a, 'H', 'inbox'));
    expect(await views(a)).toEqual({ m1: 'trash', m2: 'trash', m3: 'active' });
    expect(await listed(a, 'sent')).toEqual(['H']);
    await undoToken(await trash(a, 'H', 'sent'));
    expect(await views(a)).toEqual({ m1: 'trash', m2: 'trash', m3: 'trash' });
  });

  it('SPEC-3/R-17 xóa từ Trash hay Imported trả 409 và không đổi gì; Restore khi không có thư ở Trash trả 409; view lạ trả 400', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: a, view: 'trash' }] });
    await mail({ id: 'm2', thread: 't2', owners: [{ who: a, view: 'imported' }] });
    await mail({ id: 'm3', thread: 't3', owners: [{ who: a }] });
    expect((await trash(a, 't1', 'trash')).status).toBe(409);
    expect((await trash(a, 't2', 'imported')).status).toBe(409);
    expect((await trash(a, 't1', 'inbox')).status).toBe(409);
    expect((await restore(a, 't2')).status).toBe(409);
    expect((await restore(a, 't3')).status).toBe(409);
    expect((await post(a, 'threads/t3/trash', { view: 'STARRED' })).status).toBe(400);
    expect((await post(a, 'threads/t3/trash')).status).toBe(400);
    expect(await views(a)).toEqual({ m1: 'trash', m2: 'imported', m3: 'active' });
  });

  it('SPEC-3/AC-62 không có route xóa vĩnh viễn: mọi thao tác xóa hội thoại ở Trash bị từ chối, vẫn ở Trash và Restore dùng được', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: a, view: 'trash' }] });
    const routes = discoverRoutes(harness.app).filter((route) => route.path.startsWith('/api/mail'));
    expect(routes.filter((route) => route.method === 'DELETE' && /threads|messages/.test(route.path))).toEqual([]);
    expect(routes.filter((route) => /permanent|purge|destroy|delete|empty/i.test(route.path))).toEqual([]);

    for (const [method, path] of [['DELETE', 'threads/t1'], ['POST', 'threads/t1/delete'], ['POST', 'threads/t1/purge'], ['POST', 'threads/t1/permanent-delete'], ['DELETE', 'trash']] as const) {
      const response = await fetch(`${harness.baseUrl}/api/mail/${path}`, { method, headers: { cookie: a.cookie } });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
    expect((await trash(a, 't1', 'trash')).status).toBe(409);
    expect(await views(a)).toEqual({ m1: 'trash' });
    expect((await restore(a, 't1')).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'active' });
  });

  it('SPEC-3/AC-103 (server) Undo ở đúng giây thứ 10 thành công; sau 11 giây trả 410 và hội thoại vẫn ở Trash', async () => {
    await mail({ id: 'm1', thread: 'H1', owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 'H4', owners: [{ who: a }] });
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(start);
    const first = await undoToken(await trash(a, 'H1', 'inbox'));
    const late = await undoToken(await trash(a, 'H4', 'inbox'));

    vi.setSystemTime(start + 10_000);
    expect((await post(a, `undo/${first}`)).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'active', m2: 'trash' });

    vi.setSystemTime(start + 11_000);
    expect((await post(a, `undo/${late}`)).status).toBe(410);
    expect(await views(a)).toEqual({ m1: 'active', m2: 'trash' });
  });

  it('SPEC-3/R-04 Undo với token của alias khác, token giả hay sai dạng trả 404 cùng nội dung và không đổi gì', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: a }, { who: b }] });
    const token = await undoToken(await trash(a, 't1', 'inbox'));
    for (const bad of [token, `${token}x`, 'abc', '@@']) {
      const response = await post(b, `undo/${bad}`);
      expect(response.status, bad).toBe(404);
      const { referenceId, message, ...rest } = (await response.json()) as { referenceId: string; message: string };
      expect(message).toContain(referenceId);
      expect(rest).toEqual({ code: 'NOT_FOUND' });
    }
    expect(await views(b)).toEqual({ m1: 'active' });
    expect(await views(a)).toEqual({ m1: 'trash' });
  });

  it('SPEC-3/R-04 trash và restore với hội thoại của alias khác, id không tồn tại hay sai định dạng đều 404; không phiên thì 401', async () => {
    await mail({ id: 'm1', thread: 't1', owners: [{ who: b }] });
    for (const id of ['t1', '999999', '@@']) {
      expect((await trash(a, id, 'inbox')).status, id).toBe(404);
      expect((await restore(a, id)).status, id).toBe(404);
    }
    expect((await trash({ cookie: '' }, 't1', 'inbox')).status).toBe(401);
    expect(await views(b)).toEqual({ m1: 'active' });
  });
});
