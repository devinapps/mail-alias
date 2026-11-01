import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import { AppError } from '../../src/common/errors/error-codes';
import type { Session } from '../../src/common/guards/session.guard';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import type { MailView } from '../../src/mail/mail-view';
import { ThreadListRepository } from '../../src/mail/thread-list.repository';
import { IndexedThreadListSource, ThreadListService } from '../../src/mail/thread-list.service';
import { seedHub, testAddress } from '../support/accounts';
import { seedMailAlias } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-10, DSN-1/RZ-51: danh sách hội thoại từ chỉ mục (message_index join alias_message_state) trên PostgreSQL thật.
const BASE_DATE = 1_700_000_000_000;
const PAGE = 20;

interface Row {
  threadId: string;
  internalDate: number;
  messageIds: string[];
  unread: boolean;
}
interface Page {
  threads: Row[];
  nextCursor: string | null;
}

describe('danh sách hội thoại phân trang keyset (PLAN-4/TK-10)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let service: ThreadListService;
  let hubId: string;
  let a: { id: string; address: string };
  let b: { id: string; address: string };
  let sequence = 0;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'thread-list-paging-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
    service = new ThreadListService(new AccountRepository(pool), new IndexedThreadListSource(new ThreadListRepository(pool)));
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE alias_message_state, message_index, message_ownership, import_run, account, hub CASCADE');
    sequence = 0;
    hubId = await seedHub(pool);
    const first = (await seedMailAlias(pool, hubId, { address: testAddress('alias-a') })).account;
    const second = (await seedMailAlias(pool, hubId, { address: testAddress('alias-b') })).account;
    a = { id: first.id, address: first.address };
    b = { id: second.id, address: second.address };
  });

  const session = (aliasId: string): Session => ({ accountId: aliasId }) as Session;

  interface Seed {
    thread: string;
    date: number;
    owners: Array<{
      alias: { id: string };
      view?: 'active' | 'spam' | 'trash' | 'imported' | 'purged';
      sent?: boolean;
      read?: boolean;
    }>;
    id?: string;
  }

  // Một thư trong chỉ mục hub kèm dòng trạng thái cho mỗi alias sở hữu; trả id thư.
  const seed = async ({ thread, date, owners, id = `m${(sequence += 1)}` }: Seed): Promise<string> => {
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hubId, id, thread, date]);
    for (const { alias, view = 'active', sent = false, read = false } of owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
         VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7 / 1000.0))`,
        [alias.id, id, read, sent, view, view === 'trash' ? 'active' : null, date],
      );
    }
    return id;
  };

  const fetchPage = async (alias: { id: string }, view: MailView, cursor?: string): Promise<Page> =>
    (await service.list(session(alias.id), view, cursor)) as unknown as Page;

  // Bấm "Load more" tới khi hết; trả từng trang.
  const allPages = async (alias: { id: string }, view: MailView = 'inbox'): Promise<Page[]> => {
    const pages: Page[] = [await fetchPage(alias, view)];
    while (pages.at(-1)!.nextCursor !== null) pages.push(await fetchPage(alias, view, pages.at(-1)!.nextCursor!));
    return pages;
  };

  it('SPEC-3/AC-14: hub có 25 hội thoại của A xen kẽ 40 hội thoại của B: trang đầu đúng 20 của A mới nhất trước, Load more thêm đúng 5, không hội thoại nào của B', async () => {
    // SPEC-3/R-07: 65 hội thoại giảm dần theo thời gian, cứ 13 hội thoại thì 5 của A rồi 8 của B xen kẽ.
    const aThreads: string[] = [];
    for (let i = 0; i < 65; i += 1) {
      const mine = i % 13 < 5 ? a : b;
      const thread = `t${String(i).padStart(2, '0')}`;
      await seed({ thread, date: BASE_DATE - i * 1000, owners: [{ alias: mine }] });
      if (mine === a) aThreads.push(thread);
    }
    expect(aThreads).toHaveLength(25);

    const first = await fetchPage(a, 'inbox');
    expect(first.threads.map((row) => row.threadId)).toEqual(aThreads.slice(0, 20));
    expect(first.nextCursor).not.toBeNull();

    const second = await fetchPage(a, 'inbox', first.nextCursor!);
    expect(second.threads.map((row) => row.threadId)).toEqual(aThreads.slice(20));
    expect(second.nextCursor).toBeNull();

    const bThreads = (await allPages(b)).flatMap((page) => page.threads.map((row) => row.threadId));
    expect(bThreads).toHaveLength(40);
    expect(new Set([...aThreads, ...bThreads]).size).toBe(65);
  });

  it('SPEC-3/AC-15: alias có đúng 20 hội thoại: trang đầu 20, Load more không thêm hội thoại nào', async () => {
    for (let i = 0; i < 20; i += 1) await seed({ thread: `t${i}`, date: BASE_DATE - i * 1000, owners: [{ alias: a }] });

    const first = await fetchPage(a, 'inbox');
    expect(first.threads).toHaveLength(PAGE);
    // Không còn gì để tải thêm: server không đưa con trỏ, nút Load more không có gì để gọi.
    expect(first.nextCursor).toBeNull();
  });

  it('SPEC-3/AC-91: alias có 45 hội thoại (có hội thoại trùng thời điểm): Load more hai lần hiện 20, 20 và 5, mỗi hội thoại đúng một lần', async () => {
    const expected: string[] = [];
    for (let i = 0; i < 45; i += 1) {
      // Mỗi nhóm 3 hội thoại cùng internalDate: thứ tự phụ theo thread id, ranh giới trang (20, 40) rơi giữa một nhóm.
      const thread = `t${String(i).padStart(2, '0')}`;
      await seed({ thread, date: BASE_DATE - Math.floor(i / 3) * 1000, owners: [{ alias: a }] });
      expected.push(thread);
    }

    const pages = await allPages(a);
    expect(pages.map((page) => page.threads.length)).toEqual([20, 20, 5]);
    const listed = pages.flatMap((page) => page.threads.map((row) => row.threadId));
    expect(listed).toEqual(expected);
    expect(new Set(listed).size).toBe(45);
  });

  it('SPEC-3/AC-91: hội thoại có thư nhiều thời điểm xếp theo thư mới nhất của alias; thư mới tới đẩy hội thoại lên đầu', async () => {
    await seed({ thread: 'old', date: BASE_DATE - 5000, owners: [{ alias: a }] });
    await seed({ thread: 'mid', date: BASE_DATE - 3000, owners: [{ alias: a }] });
    await seed({ thread: 'old', date: BASE_DATE - 1000, owners: [{ alias: a }] });

    const [page] = await allPages(a);
    expect(page!.threads.map((row) => row.threadId)).toEqual(['old', 'mid']);
    expect(page!.threads[0]!.internalDate).toBe(BASE_DATE - 1000);
  });

  it('SPEC-3/AC-11: hội thoại có thư 1 tới A rồi thư 2 tới B: dòng của A chỉ có thư 1; hội thoại chỉ có thư tới B không có trong view nào của A', async () => {
    const m1 = await seed({ thread: 'shared', date: BASE_DATE - 2000, owners: [{ alias: a }] });
    const m2 = await seed({ thread: 'shared', date: BASE_DATE - 1000, owners: [{ alias: b }] });
    await seed({ thread: 'only-b', date: BASE_DATE, owners: [{ alias: b }] });
    // Thư của hub không thuộc alias nào (không dòng trạng thái).
    await seed({ thread: 'nobody', date: BASE_DATE + 1000, owners: [] });

    const inbox = await fetchPage(a, 'inbox');
    expect(inbox.threads).toEqual([{ threadId: 'shared', internalDate: BASE_DATE - 2000, messageIds: [m1], unread: true }]);
    for (const view of ['inbox', 'sent', 'spam', 'trash', 'imported'] as const) {
      const ids = (await fetchPage(a, view)).threads.map((row) => row.threadId);
      expect(ids, view).not.toContain('only-b');
      expect(ids, view).not.toContain('nobody');
    }
    const forB = await fetchPage(b, 'inbox');
    expect(forB.threads.map((row) => row.threadId)).toEqual(['only-b', 'shared']);
    expect(forB.threads[1]!.messageIds).toEqual([m2]);
  });

  it('SPEC-3/AC-36: thư spam của A có trong Spam và không có trong Inbox; thư spam của B không có trong view nào của A', async () => {
    const spamA = await seed({ thread: 'spam-a', date: BASE_DATE - 1000, owners: [{ alias: a, view: 'spam' }] });
    await seed({ thread: 'spam-b', date: BASE_DATE, owners: [{ alias: b, view: 'spam' }] });
    await seed({ thread: 'ok', date: BASE_DATE - 2000, owners: [{ alias: a }] });

    const spam = await fetchPage(a, 'spam');
    expect(spam.threads.map((row) => row.threadId)).toEqual(['spam-a']);
    expect(spam.threads[0]!.messageIds).toEqual([spamA]);
    expect((await fetchPage(a, 'inbox')).threads.map((row) => row.threadId)).toEqual(['ok']);
    for (const view of ['inbox', 'sent', 'trash', 'imported'] as const) {
      expect((await fetchPage(a, view)).threads.map((row) => row.threadId), view).not.toContain('spam-b');
    }
    expect((await fetchPage(b, 'spam')).threads.map((row) => row.threadId)).toEqual(['spam-b']);
  });

  it('SPEC-3/R-05: mỗi view chỉ lấy thư của alias ở view đó: thư nhận ở Inbox, thư đã gửi ở Sent, thư trong Trash, Imported; thư purged không hiện', async () => {
    const received = await seed({ thread: 't', date: BASE_DATE - 4000, owners: [{ alias: a, read: true }] });
    const sent = await seed({ thread: 't', date: BASE_DATE - 3000, owners: [{ alias: a, sent: true, read: true }] });
    const spam = await seed({ thread: 't', date: BASE_DATE - 2000, owners: [{ alias: a, view: 'spam' }] });
    const trash = await seed({ thread: 't', date: BASE_DATE - 1000, owners: [{ alias: a, view: 'trash' }] });
    const imported = await seed({ thread: 't', date: BASE_DATE, owners: [{ alias: a, view: 'imported' }] });
    await seed({ thread: 'gone', date: BASE_DATE + 1000, owners: [{ alias: a, view: 'purged' }] });

    const idsOf = async (view: MailView) => (await fetchPage(a, view)).threads.map((row) => row.messageIds);
    expect(await idsOf('inbox')).toEqual([[received]]);
    expect(await idsOf('sent')).toEqual([[sent]]);
    expect(await idsOf('spam')).toEqual([[spam]]);
    expect(await idsOf('trash')).toEqual([[trash]]);
    expect(await idsOf('imported')).toEqual([[imported]]);
    expect((await fetchPage(a, 'inbox')).threads[0]).toMatchObject({ internalDate: BASE_DATE - 3000, unread: false }); // SPEC-3/AC-90: ngày mới nhất tính cả thư alias đã gửi trong hội thoại
  });

  it('SPEC-3/R-07: con trỏ là chuỗi mờ, không lộ thread id; con trỏ hỏng bị từ chối 400', async () => {
    for (let i = 0; i < 21; i += 1) await seed({ thread: `visible-thread-${i}`, date: BASE_DATE - i * 1000, owners: [{ alias: a }] });
    const first = await fetchPage(a, 'inbox');
    expect(first.nextCursor).not.toContain('visible-thread');

    for (const cursor of ['not-a-cursor', '', Buffer.from('{"d":"x","t":1}').toString('base64url'), Buffer.from('[]').toString('base64url')]) {
      const error = await fetchPage(a, 'inbox', cursor).catch((e: unknown) => e);
      expect(error, cursor).toBeInstanceOf(AppError);
      expect((error as AppError).getStatus(), cursor).toBe(400);
    }
  });

  it('SPEC-3/R-07 phụ (review): con trỏ có thread id chứa byte NUL, quá dài, ký tự lạ hay phần `c` không phải base64url đều 400, không bao giờ 500 từ PostgreSQL', async () => {
    await seed({ thread: 't1', date: BASE_DATE, owners: [{ alias: a }] });
    const inner = (t: string): string => Buffer.from(JSON.stringify({ d: BASE_DATE, t })).toString('base64url');
    const outer = (c: string): string => Buffer.from(JSON.stringify({ c, l: BASE_DATE })).toString('base64url');
    // Đối chứng: cursor đúng dạng được nhận.
    expect(await fetchPage(a, 'inbox', outer(inner('t1')))).toMatchObject({ threads: [], nextCursor: null });

    const cursors = [
      outer(inner('a\u0000b')),
      outer(inner('x'.repeat(300))),
      outer(inner('a b')),
      outer(inner('a/b')),
      outer(inner('<script>')),
      outer(inner('thư')),
      outer('abc+/='),
      outer(`${inner('t1')}!`),
      outer(' '),
      outer('A'.repeat(5000)),
    ];
    for (const cursor of cursors) {
      const error = await fetchPage(a, 'inbox', cursor).catch((e: unknown) => e);
      expect(error, cursor.slice(0, 40)).toBeInstanceOf(AppError);
      expect((error as AppError).getStatus(), cursor.slice(0, 40)).toBe(400);
    }
  });
});
