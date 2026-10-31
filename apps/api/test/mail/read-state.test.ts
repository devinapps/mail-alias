import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { ThreadListRepository } from '../../src/mail/thread-list.repository';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-15, DSN-1/API-63, API-64, RZ-60: đánh dấu đọc và chưa đọc theo alias, ghi alias_message_state.read, không đọc label UNREAD của Gmail.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

describe('POST /api/mail/threads/{threadId}/read và /unread (PLAN-4/TK-15)', () => {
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
    // Harness chỉ chạy migration 0001 tới 0005 và 0009; bảng thư (0006, 0007) thêm trực tiếp vì runMigrations từ chối thứ tự đảo.
    for (const file of ['0006_import_staged.sql', '0007_mail.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    lists = new ThreadListRepository(pool);
    hub = await seedMailHub(pool, fake);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('DROP TRIGGER IF EXISTS fail_read_write ON alias_message_state');
    await pool.query('TRUNCATE alias_message_state, message_index');
    sequence = 0;
    hub = await seedMailHub(pool, fake);
    a = await login(await unique('alias-a'));
    b = await login(await unique('alias-b'));
  });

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
    internalDate: number;
    owners: Array<{ who: { id: string }; read?: boolean; sent?: boolean; view?: 'active' | 'trash' | 'purged' }>;
  }
  // Thư có dòng chỉ mục và dòng trạng thái của từng alias sở hữu; `read` mặc định chưa đọc (alias nhận, SPEC-3/R-06).
  const mail = async (input: Mail): Promise<void> => {
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, input.id, input.thread, input.internalDate]);
    for (const { who, read = false, sent = false, view = 'active' } of input.owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
         VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7 / 1000.0))`,
        [who.id, input.id, read, sent, view, view === 'trash' ? 'active' : null, input.internalDate],
      );
    }
  };

  const mark = (cookie: string, threadId: string, action: 'read' | 'unread') =>
    fetch(`${harness.baseUrl}/api/mail/threads/${threadId}/${action}`, { method: 'POST', headers: cookie === '' ? {} : { cookie } });
  // Cột read theo từng thư của một alias, như một lần tải lại trang đọc từ DB.
  const reads = async (who: { id: string }): Promise<Record<string, boolean>> => {
    const { rows } = await pool.query<{ id: string; read: boolean }>('SELECT gmail_message_id AS id, read FROM alias_message_state WHERE alias_id = $1 ORDER BY 1', [who.id]);
    return Object.fromEntries(rows.map((row) => [row.id, row.read]));
  };
  // Dấu chưa đọc của hội thoại trong danh sách Inbox, đọc lại từ DB.
  const listedUnread = async (who: { id: string }): Promise<Record<string, boolean>> =>
    Object.fromEntries((await lists.page(who.id, 'inbox')).threads.map((thread) => [thread.threadId, thread.unread]));
  // Lỗi ghi thật từ Postgres: trigger chặn mọi UPDATE của alias_message_state.
  const failWrites = () =>
    pool.query(`
      CREATE OR REPLACE FUNCTION fail_read_write() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'ghi that bai'; END $$ LANGUAGE plpgsql;
      CREATE TRIGGER fail_read_write BEFORE UPDATE ON alias_message_state FOR EACH ROW EXECUTE FUNCTION fail_read_write()`);
  const restoreWrites = () => pool.query('DROP TRIGGER fail_read_write ON alias_message_state');

  it('SPEC-3/AC-30 hội thoại có 1 thư chưa đọc: mở thì đã đọc, Mark unread còn sau tải lại; lỗi ghi vẫn chưa đọc và lần sau đánh dấu lại', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    expect(await listedUnread(a)).toEqual({ t1: true });

    // Mở hội thoại thì đã đọc: dấu chưa đọc mất, và còn mất sau khi tải lại (đọc lại từ DB).
    const opened = await mark(a.cookie, 't1', 'read');
    expect(opened.status).toBe(204);
    expect(await opened.text()).toBe('');
    expect(await reads(a)).toEqual({ m1: true });
    expect(await listedUnread(a)).toEqual({ t1: false });

    // Mark unread: dấu trở lại và còn sau khi tải lại.
    expect((await mark(a.cookie, 't1', 'unread')).status).toBe(204);
    expect(await reads(a)).toEqual({ m1: false });
    expect(await listedUnread(a)).toEqual({ t1: true });
    expect(await listedUnread(a)).toEqual({ t1: true });

    // Đánh dấu lỗi: 503, hội thoại vẫn chưa đọc.
    await failWrites();
    const failed = await mark(a.cookie, 't1', 'read');
    expect(failed.status).toBe(503);
    expect(await reads(a)).toEqual({ m1: false });
    expect(await listedUnread(a)).toEqual({ t1: true });

    // Lần mở sau đánh dấu lại.
    await restoreWrites();
    expect((await mark(a.cookie, 't1', 'read')).status).toBe(204);
    expect(await reads(a)).toEqual({ m1: true });
    expect(await listedUnread(a)).toEqual({ t1: false });
  });

  it('SPEC-3/R-16 phụ (review): Mark unread không đặt thư alias đã gửi thành chưa đọc (thư gửi ở Trash không hiện chưa đọc); hội thoại chỉ có thư gửi vẫn 204, không 404; Mark read vẫn đặt mọi thư đã đọc', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 3 * MINUTE, owners: [{ who: a, read: true }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - 2 * MINUTE, owners: [{ who: a, read: true, sent: true }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW - MINUTE, owners: [{ who: a, read: true, sent: true, view: 'trash' }] });
    await mail({ id: 'm4', thread: 't2', internalDate: NOW, owners: [{ who: a, read: true, sent: true }] });

    expect((await mark(a.cookie, 't1', 'unread')).status).toBe(204);
    expect(await reads(a)).toEqual({ m1: false, m2: true, m3: true, m4: true });
    expect((await lists.page(a.id, 'trash')).threads.map((thread) => [thread.threadId, thread.unread])).toEqual([['t1', false]]);
    expect((await lists.page(a.id, 'sent')).threads.map((thread) => thread.unread)).toEqual([false, false]);
    expect((await lists.page(a.id, 'inbox')).threads.map((thread) => [thread.threadId, thread.unread])).toEqual([['t1', true]]);

    // Hội thoại chỉ có thư gửi: vẫn tồn tại (204), thư gửi vẫn đã đọc.
    expect((await mark(a.cookie, 't2', 'unread')).status).toBe(204);
    expect((await reads(a)).m4).toBe(true);

    expect((await mark(a.cookie, 't1', 'read')).status).toBe(204);
    expect(await reads(a)).toEqual({ m1: true, m2: true, m3: true, m4: true });
  });

  it('SPEC-3/R-06 đánh dấu của alias A không đổi trạng thái của alias B cùng hội thoại: B vẫn chưa đọc', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }, { who: b }] });
    expect((await mark(a.cookie, 't1', 'read')).status).toBe(204);
    expect(await reads(a)).toEqual({ m1: true });
    expect(await reads(b)).toEqual({ m1: false });
    expect((await mark(b.cookie, 't1', 'read')).status).toBe(204);
    expect((await mark(a.cookie, 't1', 'unread')).status).toBe(204);
    expect(await reads(b)).toEqual({ m1: true });
  });

  it('SPEC-3/R-16 đánh dấu áp cho mọi thư của alias trong hội thoại, không đụng thư của alias khác hay hội thoại khác, thư purged giữ nguyên', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW - 2 * MINUTE, owners: [{ who: a }] });
    await mail({ id: 'm2', thread: 't1', internalDate: NOW - MINUTE, owners: [{ who: a, read: true, sent: true }, { who: b }] });
    await mail({ id: 'm3', thread: 't1', internalDate: NOW, owners: [{ who: a, view: 'purged' }] });
    await mail({ id: 'm4', thread: 't2', internalDate: NOW, owners: [{ who: a }] });

    expect((await mark(a.cookie, 't1', 'read')).status).toBe(204);
    expect(await reads(a)).toEqual({ m1: true, m2: true, m3: false, m4: false });
    expect(await reads(b)).toEqual({ m2: false });

    expect((await mark(a.cookie, 't1', 'unread')).status).toBe(204);
    // m2 là thư alias đã gửi: luôn đã đọc, Mark unread không đổi nó (SPEC-3/R-16 phụ, review).
    expect(await reads(a)).toEqual({ m1: false, m2: true, m3: false, m4: false });
    // Gọi lại cùng thao tác không lỗi.
    expect((await mark(a.cookie, 't1', 'unread')).status).toBe(204);
  });

  it('SPEC-3/R-16 trạng thái chỉ ở alias_message_state: không lời gọi nào tới Gmail (không đọc hay sửa label UNREAD)', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    expect((await mark(a.cookie, 't1', 'read')).status).toBe(204);
    expect((await mark(a.cookie, 't1', 'unread')).status).toBe(204);
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-3/AC-09 id của alias khác, id không tồn tại "999999" và id sai định dạng "@@" đều 404 cùng nội dung, trạng thái không đổi', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: b }] });
    for (const action of ['read', 'unread'] as const) {
      for (const id of ['t1', '999999', '@@']) {
        const response = await mark(a.cookie, id, action);
        expect(response.status, `${action} ${id}`).toBe(404);
        const { referenceId, message, ...rest } = (await response.json()) as { referenceId: string; message: string };
        expect(message).toContain(referenceId);
        expect(rest, `${action} ${id}`).toEqual({ code: 'NOT_FOUND' });
      }
    }
    expect(await reads(b)).toEqual({ m1: false });
  });

  it('SPEC-3/R-29 không có phiên thì 401 và trạng thái không đổi', async () => {
    await mail({ id: 'm1', thread: 't1', internalDate: NOW, owners: [{ who: a }] });
    expect((await mark('', 't1', 'read')).status).toBe(401);
    expect(await reads(a)).toEqual({ m1: false });
  });
});
