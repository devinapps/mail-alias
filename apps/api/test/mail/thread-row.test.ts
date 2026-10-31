import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import { AppError } from '../../src/common/errors/error-codes';
import type { Session } from '../../src/common/guards/session.guard';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GmailApiError, GmailMailClient } from '../../src/google/gmail-mail.client';
import type { MailView } from '../../src/mail/mail-view';
import { ThreadListRepository } from '../../src/mail/thread-list.repository';
import { IndexedThreadListSource, MAX_NEW_SINCE, ThreadListService } from '../../src/mail/thread-list.service';
import { logger, ThreadMetadataService } from '../../src/mail/thread-metadata.service';
import { displayName, type ThreadRow } from '../../src/mail/thread-row';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-11, DSN-1/RZ-51, DEC-18: dòng danh sách = chỉ mục (PostgreSQL thật) + một lệnh batch metadata tới Gmail giả bằng client thật.
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

interface Page {
  threads: ThreadRow[];
  nextCursor: string | null;
  newSince?: ThreadRow[];
}

describe('dòng danh sách hội thoại: người gửi, tiêu đề, snippet, số thư (PLAN-4/TK-11)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let hub: MailHubFixture;
  let service: ThreadListService;
  let a: { id: string; address: string };
  let b: { id: string; address: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'thread-row-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    service = new ThreadListService(
      new AccountRepository(pool),
      new IndexedThreadListSource(new ThreadListRepository(pool)),
      new ThreadMetadataService(pool, client),
    );
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    await fake.stop();
    rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE alias_message_state, message_index, message_ownership, import_run, account, hub CASCADE');
    fake.reset();
    sequence = 0;
    hub = await seedMailHub(pool, fake);
    const first = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-a') })).account;
    const second = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-b') })).account;
    a = { id: first.id, address: first.address };
    b = { id: second.id, address: second.address };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const session = (aliasId: string): Session => ({ accountId: aliasId }) as Session;
  const list = async (alias: { id: string }, view: MailView = 'inbox', cursor?: string): Promise<Page> =>
    (await service.list(session(alias.id), view, cursor)) as unknown as Page;

  interface Mail {
    thread: string;
    // Tên hiển thị và địa chỉ trong header From.
    from: { name: string; address: string };
    subject?: string;
    internalDate: number;
    // Header Date người gửi viết, khác thời điểm hub nhận.
    date?: Date;
    owners: Array<{ alias: { id: string }; view?: 'active' | 'spam' | 'trash' | 'imported'; sent?: boolean; read?: boolean }>;
    labelIds?: string[];
    id?: string;
  }

  // Thư có thật trong hộp thư hub giả, kèm dòng chỉ mục và dòng trạng thái của từng alias sở hữu; trả id thư.
  const mail = async (input: Mail): Promise<string> => {
    const id = input.id ?? `m${(sequence += 1)}`;
    deliverMail(hub.mailbox, {
      id,
      threadId: input.thread,
      internalDate: input.internalDate,
      from: `${input.from.name} <${input.from.address}>`,
      to: [hub.address],
      subject: input.subject ?? `Tieu de ${id}`,
      body: `Noi dung ${id}`,
      ...(input.date === undefined ? {} : { date: input.date }),
      ...(input.labelIds === undefined ? {} : { labelIds: input.labelIds }),
    });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, input.thread, input.internalDate]);
    for (const { alias, view = 'active', sent = false, read = true } of input.owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
         VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7 / 1000.0))`,
        [alias.id, id, read, sent, view, view === 'trash' ? 'active' : null, input.internalDate],
      );
    }
    return id;
  };

  const person = (name: string) => ({ name, address: testAddress(name.toLowerCase().replaceAll(' ', '-')) });

  it('SPEC-3/AC-16: hội thoại có thư từ 5 người gửi khác nhau, thư cuối chưa đọc: dòng hiện 3 tên rồi "+2", có dấu chưa đọc, tiêu đề và snippet lấy từ Gmail bằng một lệnh batch', async () => {
    const names = ['Anh A', 'Binh B', 'Chi C', 'Dung D', 'Em E'];
    for (const [index, name] of names.entries()) {
      await mail({
        thread: 'th',
        from: person(name),
        subject: `Re ${index}`,
        internalDate: NOW - (names.length - index) * MINUTE,
        owners: [{ alias: a, read: index < names.length - 1 }],
      });
    }

    const { threads } = await list(a);
    expect(threads).toHaveLength(1);
    const row = threads[0]!;
    expect(row.senders.map((sender) => sender.name)).toEqual(['Anh A', 'Binh B', 'Chi C']);
    expect(row.moreSenders).toBe(2);
    expect(row.unread).toBe(true);
    // Tiêu đề và snippet của thư mới nhất của alias trong view.
    expect(row.subject).toBe('Re 4');
    expect(row.snippet).toBe('Noi dung m5');
    expect(row.messageCount).toBe(5);
    // DSN-1/RZ-51: đúng một lệnh batch cho cả trang, không lệnh messages.get lẻ.
    expect(fake.callCount('batch')).toBe(1);
    expect(fake.callCount('messages.get')).toBe(0);
  });

  it('SPEC-3/AC-16: dấu chưa đọc theo alias: hội thoại chỉ có thư đã đọc không có dấu, và thư chưa đọc của alias khác không làm hiện dấu', async () => {
    await mail({ thread: 'read', from: person('Anh A'), internalDate: NOW - 2 * MINUTE, owners: [{ alias: a, read: true }, { alias: b, read: false }] });
    await mail({ thread: 'unread', from: person('Binh B'), internalDate: NOW - 3 * MINUTE, owners: [{ alias: a, read: false }] });

    const { threads } = await list(a);
    expect(threads.map((row) => [row.threadId, row.unread])).toEqual([
      ['read', false],
      ['unread', true],
    ]);
  });

  it('SPEC-3/AC-92: hội thoại có thư từ X, rồi alias trả lời, rồi X trả lời, rồi Y gửi: hiện "X", "tôi", "Y" không có "+N", X một lần', async () => {
    const x = person('X');
    const y = person('Y');
    await mail({ thread: 'th', from: x, internalDate: NOW - 4 * MINUTE, owners: [{ alias: a }] });
    // Thư alias trả lời nằm ở Sent (cờ sent_by_alias), From viết hoa khác chữ thường để địa chỉ phải được chuẩn hóa trước khi so.
    await mail({
      thread: 'th',
      from: { name: 'Ten Alias', address: a.address.toUpperCase() },
      internalDate: NOW - 3 * MINUTE,
      labelIds: ['SENT'],
      owners: [{ alias: a, sent: true }],
    });
    await mail({ thread: 'th', from: x, internalDate: NOW - 2 * MINUTE, owners: [{ alias: a }] });
    await mail({ thread: 'th', from: y, internalDate: NOW - MINUTE, owners: [{ alias: a }] });

    const { threads } = await list(a);
    const row = threads[0]!;
    expect(row.senders).toEqual([
      { name: 'X', isSelf: false },
      { name: 'tôi', isSelf: true },
      { name: 'Y', isSelf: false },
    ]);
    expect(row.moreSenders).toBe(0);
    // Số thư chỉ đếm thư của alias ở view Inbox: thư alias đã gửi ở Sent.
    expect(row.messageCount).toBe(3);
  });

  it('SPEC-3/AC-92: thư Inbox có From là chính alias (khác chữ hoa, có tên hiển thị) cũng hiện "tôi" đúng một lần', async () => {
    await mail({ thread: 'th', from: { name: 'Ten Alias', address: a.address.toUpperCase() }, internalDate: NOW - 2 * MINUTE, owners: [{ alias: a }] });
    await mail({ thread: 'th', from: { name: 'Ten Khac', address: a.address }, internalDate: NOW - MINUTE, owners: [{ alias: a }] });

    const row = (await list(a)).threads[0]!;
    expect(row.senders).toEqual([{ name: 'tôi', isSelf: true }]);
    expect(row.moreSenders).toBe(0);
  });

  it('SPEC-3/AC-86: thư 1 và 2 tới A ở Inbox, thư 3 tới A bị gắn SPAM, thư 4 tới B cùng hub: Inbox đếm 2, Spam đếm 1, không dòng nào đếm thư 4', async () => {
    const x = person('X');
    await mail({ thread: 'th', from: x, internalDate: NOW - 4 * MINUTE, owners: [{ alias: a }] });
    await mail({ thread: 'th', from: x, internalDate: NOW - 3 * MINUTE, owners: [{ alias: a }] });
    await mail({ thread: 'th', from: x, internalDate: NOW - 2 * MINUTE, owners: [{ alias: a, view: 'spam' }], labelIds: ['SPAM'] });
    await mail({ thread: 'th', from: person('Nguoi Cua B'), internalDate: NOW - MINUTE, owners: [{ alias: b }] });

    const inbox = (await list(a, 'inbox')).threads;
    const spam = (await list(a, 'spam')).threads;
    expect(inbox.map((row) => row.messageCount)).toEqual([2]);
    expect(spam.map((row) => row.messageCount)).toEqual([1]);
    // Người gửi của thư B không lọt vào dòng nào của A.
    for (const row of [...inbox, ...spam]) expect(row.senders.map((sender) => sender.name)).toEqual(['X']);
  });

  it('SPEC-3/AC-89: m1 có header Date 01/01/2020 hub nhận 10:00 hôm nay, m2 có header Date ngày mai hub nhận 09:00 hôm nay: m1 ở trên m2, thời gian tính từ 10:00 và 09:00', async () => {
    const at = (hour: number) => new Date(2027, 0, 15, hour, 0, 0).getTime();
    await mail({ thread: 't-m1', id: 'm1', from: person('X'), internalDate: at(10), date: new Date('2020-01-01T00:00:00Z'), owners: [{ alias: a }] });
    await mail({ thread: 't-m2', id: 'm2', from: person('X'), internalDate: at(9), date: new Date(at(9) + 24 * 60 * MINUTE), owners: [{ alias: a }] });

    const { threads } = await list(a);
    expect(threads.map((row) => row.threadId)).toEqual(['t-m1', 't-m2']);
    expect(threads.map((row) => row.internalDate)).toEqual([at(10), at(9)]);
  });

  it('SPEC-3/R-07: Load more mang listed_at của lần tải đầu và trả newSince[] gồm hội thoại có thư mới sau đó (kể cả hội thoại đã nằm trong trang trước), mới nhất trước', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    for (let i = 0; i < 25; i += 1) {
      await mail({ thread: `t${String(i).padStart(2, '0')}`, from: person('X'), internalDate: NOW - (i + 1) * MINUTE, owners: [{ alias: a }] });
    }
    const first = await list(a);
    expect(first.threads).toHaveLength(20);
    expect(first.newSince).toBeUndefined();

    // Sau khi trang đầu đã tải: thư mới vào hội thoại cũ t22 (nằm ở trang sau), vào t03 (đã nằm ở trang đầu) và hội thoại mới hoàn toàn.
    vi.spyOn(Date, 'now').mockReturnValue(NOW + 10 * MINUTE);
    await mail({ thread: 't22', from: person('Y'), internalDate: NOW + MINUTE, owners: [{ alias: a }] });
    await mail({ thread: 'fresh', from: person('Z'), internalDate: NOW + 2 * MINUTE, owners: [{ alias: a }] });
    await mail({ thread: 't03', from: person('W'), internalDate: NOW + 3 * MINUTE, owners: [{ alias: a }] });

    const second = await list(a, 'inbox', first.nextCursor!);
    expect(second.newSince?.map((row) => row.threadId)).toEqual(['t03', 'fresh', 't22']);
    expect(second.newSince?.[0]).toMatchObject({ subject: expect.any(String), senders: [{ name: 'X' }, { name: 'W' }] });
    // Trang sau tiếp ngay sau hội thoại cuối đã hiện, không lấy hội thoại đã nhảy lên đầu.
    expect(second.threads.map((row) => row.threadId)).toEqual(['t20', 't21', 't23', 't24']);
    // listed_at không đổi qua các lần Load more: trang thứ ba (nếu có) vẫn dùng mốc của lần tải đầu.
    expect(second.nextCursor).toBeNull();
  });

  // Cursor đúng như server cấp nhưng `l` bị trình duyệt sửa.
  const withListedAt = (cursor: string, l: number): string => {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { c: string; l: number };
    return Buffer.from(JSON.stringify({ ...value, l })).toString('base64url');
  };
  const HOUR = 60 * MINUTE;

  it('SPEC-3/R-07 phụ (review): cursor có l là 0 hay số âm không quét toàn view: newSince chỉ gồm hội thoại trong 24 giờ gần nhất, không kéo thư cũ từ Gmail', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    // 5 hội thoại trong 24 giờ, 50 hội thoại cũ hơn 24 giờ (view có 55 hội thoại, trang đầu 20).
    for (let i = 0; i < 5; i += 1) await mail({ thread: `new${i}`, from: person('X'), internalDate: NOW - (i + 1) * MINUTE, owners: [{ alias: a }] });
    for (let i = 0; i < 50; i += 1) await mail({ thread: `old${String(i).padStart(2, '0')}`, from: person('X'), internalDate: NOW - 25 * HOUR - i * MINUTE, owners: [{ alias: a }] });
    const first = await list(a);
    expect(first.nextCursor).not.toBeNull();

    for (const l of [0, -1, -NOW, Number.MIN_SAFE_INTEGER]) {
      fake.calls.length = 0;
      const page = await list(a, 'inbox', withListedAt(first.nextCursor!, l));
      expect(page.newSince?.map((row) => row.threadId), String(l)).toEqual(['new0', 'new1', 'new2', 'new3', 'new4']);
      // Chỉ metadata của hội thoại trong cửa sổ và trang Load more, không phải của cả view.
      const fetched = fake.callCount('batch');
      expect(fetched, String(l)).toBe(1);
    }
  });

  it('SPEC-3/R-07 phụ (review): newSince không vượt trần MAX_NEW_SINCE (100 hội thoại, mới nhất trước) dù có nhiều hội thoại mới hơn hay cursor có l trong tương lai thì rỗng', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    expect(MAX_NEW_SINCE).toBe(100);
    for (let i = 0; i < 130; i += 1) {
      await mail({ thread: `t${String(i).padStart(3, '0')}`, from: person('X'), internalDate: NOW - (i + 1) * MINUTE, owners: [{ alias: a }] });
    }
    const first = await list(a);
    const capped = await list(a, 'inbox', withListedAt(first.nextCursor!, NOW - 23 * HOUR));
    expect(capped.newSince).toHaveLength(MAX_NEW_SINCE);
    expect(capped.newSince?.map((row) => row.threadId)).toEqual(Array.from({ length: MAX_NEW_SINCE }, (_, i) => `t${String(i).padStart(3, '0')}`));

    // l tương lai bị kẹp về hiện tại: không có thư nào mới hơn.
    const future = await list(a, 'inbox', withListedAt(first.nextCursor!, NOW + 365 * 24 * HOUR));
    expect(future.newSince).toEqual([]);
  });

  it('SPEC-3/R-07: trang đầu không có hội thoại thì không gọi Gmail', async () => {
    expect(await list(a)).toEqual({ threads: [], nextCursor: null });
    expect(fake.callCount()).toBe(0);
  });

  // Thư có trong chỉ mục (và dòng trạng thái của alias) nhưng Gmail không còn: thư mồ côi.
  const orphan = async (id: string, thread: string, internalDate: number, owner: { id: string } = a): Promise<void> => {
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, thread, internalDate]);
    await pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, $2, true, false, 'active', to_timestamp($3 / 1000.0))`,
      [owner.id, id, internalDate],
    );
  };

  it('SPEC-3/R-09 phụ (chủ dự án quyết): thư mồ côi 404 trong batch bị bỏ qua, các thư khác vẫn hiện; không tính vào số thư, người gửi, tiêu đề, snippet', async () => {
    const warn = vi.spyOn(logger, 'warn');
    await mail({ thread: 'th', id: 'm-old', from: person('X'), subject: 'Cu', internalDate: NOW - 3 * MINUTE, owners: [{ alias: a }] });
    // Thư mới nhất của hội thoại là thư mồ côi: tiêu đề và snippet lấy từ thư còn lại mới nhất.
    await orphan('m-ghost', 'th', NOW - MINUTE);
    await mail({ thread: 'other', from: person('Y'), internalDate: NOW - 2 * MINUTE, owners: [{ alias: a }] });

    const { threads } = await list(a);
    expect(threads.map((row) => row.threadId)).toEqual(['th', 'other']);
    const row = threads[0]!;
    expect(row).toMatchObject({ subject: 'Cu', snippet: 'Noi dung m-old', messageCount: 1, moreSenders: 0, internalDate: NOW - MINUTE });
    expect(row.senders.map((sender) => sender.name)).toEqual(['X']);
    expect(fake.callCount('batch')).toBe(1);
    // Một dòng cảnh báo tổng cho cả trang, mang số lượng và id thư, không địa chỉ.
    const orphanWarnings = warn.mock.calls.filter(([object]) => 'orphanCount' in (object as object));
    expect(orphanWarnings).toHaveLength(1);
    expect(orphanWarnings[0]![0]).toEqual({ orphanCount: 1, messageIds: ['m-ghost'] });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('@');
  });

  it('SPEC-3/R-09 phụ (review): 8 thư mồ côi trên một trang ghi MỘT dòng cảnh báo với tổng số 8 và tối đa 5 id đầu; không thư mồ côi thì không cảnh báo', async () => {
    const warn = vi.spyOn(logger, 'warn');
    await mail({ thread: 'ok', from: person('X'), internalDate: NOW, owners: [{ alias: a }] });
    expect((await list(a)).threads).toHaveLength(1);
    expect(warn.mock.calls.filter(([object]) => 'orphanCount' in (object as object))).toHaveLength(0);

    for (let i = 0; i < 8; i += 1) await orphan(`ghost${i}`, `th${i}`, NOW - (i + 1) * MINUTE);
    await list(a);
    const orphanWarnings = warn.mock.calls.filter(([object]) => 'orphanCount' in (object as object));
    expect(orphanWarnings).toHaveLength(1);
    const logged = orphanWarnings[0]![0] as { orphanCount: number; messageIds: string[] };
    expect(logged.orphanCount).toBe(8);
    expect(logged.messageIds).toHaveLength(5);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('@');
  });

  it('SPEC-3/R-09 phụ (chủ dự án quyết): hội thoại mà mọi thư của alias đều mồ côi bị ẩn khỏi trang, nextCursor vẫn theo trang chỉ mục', async () => {
    for (let i = 0; i < 21; i += 1) {
      const thread = `t${String(i).padStart(2, '0')}`;
      if (i === 5) await orphan(`ghost${i}`, thread, NOW - (i + 1) * MINUTE);
      else await mail({ thread, from: person('X'), internalDate: NOW - (i + 1) * MINUTE, owners: [{ alias: a }] });
    }
    const first = await list(a);
    // Trang chỉ mục có đủ 20 hội thoại, một bị ẩn nên còn 19 dòng; Load more tiếp ngay sau hội thoại cuối của trang chỉ mục.
    expect(first.threads.map((row) => row.threadId)).toEqual(
      Array.from({ length: 20 }, (_, i) => `t${String(i).padStart(2, '0')}`).filter((thread) => thread !== 't05'),
    );
    expect(first.nextCursor).not.toBeNull();
    const second = await list(a, 'inbox', first.nextCursor!);
    expect(second.threads.map((row) => row.threadId)).toEqual(['t20']);
    expect(second.nextCursor).toBeNull();
  });

  it('SPEC-3/R-09 phụ: lệnh batch lỗi cả lệnh (429, 5xx) vẫn trả 503 (Try again), không trả danh sách rỗng', async () => {
    await mail({ thread: 'th', from: person('X'), internalDate: NOW - MINUTE, owners: [{ alias: a }] });
    for (const status of [429, 500]) {
      fake.failNext('batch', { status, reason: status === 429 ? 'rateLimitExceeded' : 'backendError' });
      const failed = await list(a).catch((error: unknown) => error);
      expect(failed, String(status)).toBeInstanceOf(AppError);
      expect((failed as AppError).getStatus(), String(status)).toBe(503);
      expect((failed as AppError).code, String(status)).toBe('SERVICE_UNAVAILABLE');
    }
    // Đối chứng: hết lỗi thì dòng hiện bình thường.
    expect((await list(a)).threads).toHaveLength(1);
  });

  it('SPEC-3/R-09 phụ: lỗi của riêng một thư khác 404 (ví dụ 403) vẫn làm cả trang 503', async () => {
    await mail({ thread: 'th', from: person('X'), internalDate: NOW - MINUTE, owners: [{ alias: a }] });
    const failing = {
      batchGetMetadata: async (_ref: unknown, ids: readonly string[]) => ids.map((id) => ({ id, error: new GmailApiError(403, 'forbidden') })),
    } as unknown as GmailMailClient;
    const guarded = new ThreadListService(
      new AccountRepository(pool),
      new IndexedThreadListSource(new ThreadListRepository(pool)),
      new ThreadMetadataService(pool, failing),
    );
    const error = await guarded.list(session(a.id), 'inbox').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).getStatus()).toBe(503);
  });

  it('SPEC-3/R-09: chưa có client Gmail thì danh sách có hội thoại trả 503 (Try again), không gọi Gmail; chỉ mục rỗng vẫn trả trang rỗng', async () => {
    const withoutClient = new ThreadListService(
      new AccountRepository(pool),
      new IndexedThreadListSource(new ThreadListRepository(pool)),
      new ThreadMetadataService(pool),
    );
    expect(await withoutClient.list(session(a.id), 'inbox')).toEqual({ threads: [], nextCursor: null });
    await mail({ thread: 'th', from: person('X'), internalDate: NOW - MINUTE, owners: [{ alias: a }] });
    const error = await withoutClient.list(session(a.id), 'inbox').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).getStatus()).toBe(503);
    expect(fake.callCount()).toBe(0);
  });

  it('SPEC-3/R-07: con trỏ vẫn mờ và con trỏ hỏng vẫn bị từ chối 400 sau khi mang listed_at', async () => {
    for (let i = 0; i < 21; i += 1) {
      await mail({ thread: `visible-thread-${i}`, from: person('X'), internalDate: NOW - (i + 1) * MINUTE, owners: [{ alias: a }] });
    }
    const first = await list(a);
    expect(first.nextCursor).not.toBeNull();
    expect(first.nextCursor).not.toContain('visible-thread');
    for (const cursor of ['not-a-cursor', '', Buffer.from('{"d":1,"t":"x"}').toString('base64url')]) {
      const error = await list(a, 'inbox', cursor).catch((e: unknown) => e);
      expect((error as AppError).getStatus(), cursor).toBe(400);
    }
  });
});

describe('tên hiển thị người gửi (PLAN-4/TK-11)', () => {
  const sample = testAddress('x');
  it.each([
    [`Nguyen Van A <${sample}>`, 'Nguyen Van A'],
    [`"Nguyen, Van A" <${sample}>`, 'Nguyen, Van A'],
    [`"Co \\"ngoac\\"" <${sample}>`, 'Co "ngoac"'],
    [`<${sample}>`, ''],
    [sample, ''],
  ])('SPEC-3/R-07 %s cho tên %j', (header, expected) => {
    expect(displayName(header)).toBe(expected);
  });
});
