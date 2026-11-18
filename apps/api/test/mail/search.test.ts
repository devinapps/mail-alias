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
import type { GmailMailClient } from '../../src/google/gmail-mail.client';
import type { GmailBatchItem, GmailListOptions, GmailListPage } from '../../src/google/gmail-mail.types';
import { escapeSearchTerm } from '../../src/mail/query-escape';
import { SearchService } from '../../src/mail/search.service';
import { seedHub, testAddress } from '../support/accounts';
import { seedMailAlias } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-47, DSN-1/API-80, DSN-1/RZ-69: tìm thư trên PostgreSQL thật; Gmail là client giả đếm lời gọi. Gmail thật tìm trên cả hộp thư hub,
// nên client giả trả MỌI thư của hub cho mọi chuỗi tìm (kể cả thư của alias cùng hub): lọc phải nằm ở phía ta.
const BASE_DATE = 1_700_000_000_000;

interface ResultRow {
  id: string;
  threadId: string;
  internalDate: number;
  subject: string;
  snippet: string;
  from: string;
}
interface Page {
  results: ResultRow[];
  nextCursor: string | null;
}

describe('tìm thư của alias (PLAN-4/TK-47)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let service: SearchService;
  let hubId: string;
  let a: { id: string; address: string };
  let b: { id: string; address: string };
  let sequence = 0;
  let hubMessages: Array<{ id: string; threadId: string }> = [];
  let listCalls: GmailListOptions[] = [];
  let batchCalls = 0;
  // Báo cáo kiểm thử 2026-11-09: Gmail chỉ khớp từ nguyên. `gmailKnows` giới hạn thư mà list của Gmail trả; `content` đổi tiêu đề và đoạn trích.
  let gmailKnows: ((id: string) => boolean) | undefined;
  let content: Record<string, { subject?: string; snippet?: string }> = {};

  const client = {
    async listMessages(_ref: unknown, options: GmailListOptions = {}): Promise<GmailListPage> {
      listCalls.push(options);
      const size = options.maxResults ?? 100;
      const offset = Number(options.pageToken ?? 0);
      // Thứ tự cố ý khác thứ tự đúng (theo id tăng dần = cũ trước) để chứng minh server tự xếp mới nhất trước.
      const all = hubMessages.filter((message) => gmailKnows?.(message.id) ?? true).sort((x, y) => (x.id < y.id ? -1 : 1));
      return {
        messages: all.slice(offset, offset + size),
        ...(offset + size < all.length ? { nextPageToken: String(offset + size) } : {}),
      };
    },
    async batchGetMetadata(_ref: unknown, ids: readonly string[]): Promise<GmailBatchItem[]> {
      batchCalls += 1;
      return ids.map((id) => ({
        id,
        message: {
          id,
          threadId: `t-${id}`,
          snippet: content[id]?.snippet ?? `snippet ${id}`,
          internalDate: '0',
          payload: { headers: [{ name: 'Subject', value: content[id]?.subject ?? `Tieu de ${id}` }, { name: 'From', value: `Nguoi gui ${id} <x@example.invalid>` }] },
        },
      })) as GmailBatchItem[];
    },
  } as unknown as GmailMailClient;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'search-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
    service = new SearchService(new AccountRepository(pool), pool, client);
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE alias_message_state, message_index, message_ownership, import_run, account, hub CASCADE');
    sequence = 0;
    hubMessages = [];
    listCalls = [];
    batchCalls = 0;
    gmailKnows = undefined;
    content = {};
    hubId = await seedHub(pool);
    const first = (await seedMailAlias(pool, hubId, { address: testAddress('alias-a') })).account;
    const second = (await seedMailAlias(pool, hubId, { address: testAddress('alias-b') })).account;
    a = { id: first.id, address: first.address };
    b = { id: second.id, address: second.address };
  });

  const session = (aliasId: string): Session => ({ accountId: aliasId }) as Session;
  const search = async (alias: { id: string }, q: string, cursor?: string): Promise<Page> =>
    (await service.search(session(alias.id), q, cursor)) as unknown as Page;

  // Thư trong hộp thư hub (Gmail có), chỉ mục và trạng thái của alias sở hữu.
  const seed = async (alias: { id: string }, date: number, view: 'active' | 'spam' | 'trash' | 'imported' = 'active', sent = false): Promise<string> => {
    const id = `m${String((sequence += 1)).padStart(3, '0')}`;
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hubId, id, `t-${id}`, date]);
    await pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
       VALUES ($1, $2, false, $3, $4, $5, to_timestamp($6 / 1000.0))`,
      [alias.id, id, sent, view, view === 'trash' ? 'active' : null, date],
    );
    hubMessages.push({ id, threadId: `t-${id}` });
    return id;
  };

  it('SPEC-3/AC-53 alias A tìm "hopdong" và "x OR to:b@x": thấy thư của mình, không thư nào của b@x, chuỗi gửi Gmail là một cụm từ trong ngoặc kép', async () => {
    const mine = await seed(a, BASE_DATE);
    const theirs = await seed(b, BASE_DATE + 1000);
    for (const q of ['hopdong', `x OR to:${b.address}`]) {
      listCalls = [];
      const page = await search(a, q);
      expect(page.results.map((row) => row.id), q).toEqual([mine]);
      expect(page.results.map((row) => row.id)).not.toContain(theirs);
      expect(listCalls.length).toBeGreaterThan(0);
      for (const call of listCalls) expect(call.q).toBe(escapeSearchTerm(q));
    }
    const [row] = (await search(a, 'hopdong')).results;
    expect(row).toMatchObject({ id: mine, threadId: `t-${mine}`, internalDate: BASE_DATE, subject: `Tieu de ${mine}`, snippet: `snippet ${mine}` });
  });

  it('SPEC-3/AC-80 bảy chuỗi tìm gồm "", ") OR (to:b@x", "in:anywhere": không kết quả nào chứa thư của b@x, chuỗi rỗng không gọi Google', async () => {
    const mine = await seed(a, BASE_DATE);
    const theirs = [await seed(b, BASE_DATE + 1000), await seed(b, BASE_DATE + 2000, 'spam')];
    const hostile = ['', ') OR (to:b@x', '{to:b@x}', '-from:a@x', 'label:INBOX', 'in:anywhere', 'deliveredto:b@x'];
    for (const q of hostile) {
      listCalls = [];
      const page = await search(a, q);
      const ids = page.results.map((row) => row.id);
      for (const other of theirs) expect(ids, q).not.toContain(other);
      expect(ids.every((id) => id === mine), q).toBe(true);
      if (q === '') {
        expect(page.results, q).toEqual([]);
        expect(page.nextCursor).toBeNull();
        expect(listCalls, q).toHaveLength(0);
      } else {
        // Toàn bộ chuỗi của người dùng nằm trong một cặp ngoặc kép: không toán tử nào còn hiệu lực.
        expect(listCalls.length, q).toBeGreaterThan(0);
        for (const call of listCalls) {
          expect(call.q, q).toMatch(/^"[^"]*"$/);
          expect(call.includeSpamTrash, q).toBeFalsy();
          expect(call.labelIds, q).toBeUndefined();
        }
      }
    }
  });

  it('Báo cáo kiểm thử: tìm "999" ra thư có "999999" trong tiêu đề hoặc đoạn trích dù Gmail không khớp; thư khác và thư của alias khác không vào kết quả', async () => {
    const inSubject = await seed(a, BASE_DATE);
    const inSnippet = await seed(a, BASE_DATE + 1000);
    const unrelated = await seed(a, BASE_DATE + 2000);
    const theirs = await seed(b, BASE_DATE + 3000);
    gmailKnows = () => false;
    content = {
      [inSubject]: { subject: 'Don hang 999999' },
      [inSnippet]: { snippet: 'ma so 999999 da xu ly' },
      [theirs]: { subject: 'Cua alias khac 999999' },
    };
    const page = await search(a, '999');
    expect(page.results.map((row) => row.id)).toEqual([inSnippet, inSubject]);
    expect(page.results.map((row) => row.id)).not.toContain(unrelated);
    expect(page.results.map((row) => row.id)).not.toContain(theirs);
    // Không phân biệt hoa thường; từ khóa một ký tự không quét.
    content[inSubject] = { subject: 'Hop Dong ABC' };
    expect((await search(a, 'hop dong')).results.map((row) => row.id)).toEqual([inSubject]);
    expect((await search(a, '9')).results).toEqual([]);
  });

  it('SPEC-3/AC-80 escape: dấu ngoặc kép trong chuỗi không thoát được cụm từ', () => {
    expect(escapeSearchTerm('hopdong')).toBe('"hopdong"');
    expect(escapeSearchTerm(') OR (to:b@x')).toBe('") OR (to:b@x"');
    expect(escapeSearchTerm('a" OR to:b@x OR "c')).toMatch(/^"[^"]*"$/);
    expect(escapeSearchTerm('   ')).toBe('');
    expect(escapeSearchTerm('  nhieu   khoang   trang  ')).toBe('"nhieu khoang trang"');
  });

  it('SPEC-3/AC-65 25 thư của A xen 30 thư của alias cùng hub: trang đầu đúng 20 của A mới nhất trước, trang sau 5, không thư của B', async () => {
    const mine: string[] = [];
    for (let i = 0; i < 55; i += 1) {
      const date = BASE_DATE - i * 1000;
      // Cứ 11 thư thì 5 của A rồi 6 của B xen kẽ.
      if (i % 11 < 5) mine.push(await seed(a, date));
      else await seed(b, date);
    }
    expect(mine).toHaveLength(25);

    const first = await search(a, 'baocao');
    expect(first.results.map((row) => row.id)).toEqual(mine.slice(0, 20));
    expect(first.nextCursor).not.toBeNull();
    // Cursor mờ: chỉ ký tự base64url.
    expect(first.nextCursor).toMatch(/^[A-Za-z0-9_-]+$/);

    const second = await search(a, 'baocao', first.nextCursor!);
    expect(second.results.map((row) => row.id)).toEqual(mine.slice(20));
    expect(second.nextCursor).toBeNull();
    expect(batchCalls).toBe(2);
  });

  it('SPEC-3/AC-65 đúng 20 thư thì không có trang sau; cursor hỏng bị từ chối 400 trước khi gọi Google', async () => {
    for (let i = 0; i < 20; i += 1) await seed(a, BASE_DATE - i * 1000);
    expect((await search(a, 'baocao')).nextCursor).toBeNull();
    listCalls = [];
    for (const cursor of ['%%%', Buffer.from('{"d":"x"}').toString('base64url'), Buffer.from(JSON.stringify({ d: 1, t: 'a\u0000' })).toString('base64url')]) {
      await expect(search(a, 'baocao', cursor)).rejects.toMatchObject({ status: 400 });
    }
    expect(listCalls).toHaveLength(0);
  });

  it('SPEC-3/AC-112 5 thư khớp "baocao": Inbox, Sent, Imported, Spam, Trash: đúng 3 kết quả từ Inbox, Sent và Imported', async () => {
    const inbox = await seed(a, BASE_DATE);
    const sent = await seed(a, BASE_DATE + 1000, 'active', true);
    const imported = await seed(a, BASE_DATE + 2000, 'imported');
    await seed(a, BASE_DATE + 3000, 'spam');
    await seed(a, BASE_DATE + 4000, 'trash');
    const page = await search(a, 'baocao');
    expect(page.results.map((row) => row.id)).toEqual([imported, sent, inbox]);
    expect(page.nextCursor).toBeNull();
  });

  it('SPEC-3/AC-68 địa chỉ alias "   ": tìm "abc" thất bại 500 với 0 lời gọi tới Google', async () => {
    const blank = (await seedMailAlias(pool, hubId, { address: testAddress('alias-blank') })).account;
    await pool.query('ALTER TABLE account DROP CONSTRAINT account_address_normalized_check');
    await pool.query('UPDATE account SET address = $2 WHERE id = $1', [blank.id, '   ']);
    await seed(a, BASE_DATE);
    const failure = await search(blank, 'abc').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).getStatus()).toBe(500);
    expect(listCalls).toHaveLength(0);
    expect(batchCalls).toBe(0);
  });
});
