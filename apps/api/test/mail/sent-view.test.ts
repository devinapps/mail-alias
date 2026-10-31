import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import type { Session } from '../../src/common/guards/session.guard';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import type { MailView } from '../../src/mail/mail-view';
import { ThreadListRepository } from '../../src/mail/thread-list.repository';
import { IndexedThreadListSource, ThreadListService } from '../../src/mail/thread-list.service';
import { ThreadMetadataService } from '../../src/mail/thread-metadata.service';
import type { ThreadRow } from '../../src/mail/thread-row';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-12, DSN-1/RZ-52: view Sent = chỉ mục (PostgreSQL thật, cờ sent_by_alias) + một lệnh batch metadata tới Gmail giả bằng client thật.
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;

interface Page {
  threads: ThreadRow[];
  nextCursor: string | null;
}

describe('view Sent: "To:" người nhận To, không Cc, Bcc, không dấu chưa đọc (PLAN-4/TK-12)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let hub: MailHubFixture;
  let service: ThreadListService;
  let a: { id: string; address: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'sent-view-'));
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
    a = { id: first.id, address: first.address };
  });

  const session = (aliasId: string): Session => ({ accountId: aliasId }) as Session;
  const list = async (view: MailView): Promise<Page> => (await service.list(session(a.id), view)) as unknown as Page;
  const person = (name: string): string => testAddress(name);

  interface Mail {
    thread: string;
    from: string;
    to: string[];
    cc?: string[];
    bcc?: string[];
    internalDate: number;
    sent: boolean;
    read?: boolean;
  }

  // Thư có thật trong hộp thư hub giả kèm dòng chỉ mục và dòng trạng thái của alias a.
  const mail = async (input: Mail): Promise<string> => {
    const id = `m${(sequence += 1)}`;
    deliverMail(hub.mailbox, {
      id,
      threadId: input.thread,
      internalDate: input.internalDate,
      from: input.from,
      to: input.to,
      ...(input.cc === undefined ? {} : { cc: input.cc }),
      ...(input.bcc === undefined ? {} : { extraHeaders: { Bcc: input.bcc.join(', ') } }),
      subject: `Tieu de ${id}`,
      body: `Noi dung ${id}`,
      labelIds: input.sent ? ['SENT'] : ['INBOX', 'UNREAD'],
    });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, input.thread, input.internalDate]);
    await pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
       VALUES ($1, $2, $3, $4, 'active', to_timestamp($5 / 1000.0))`,
      [a.id, id, input.read ?? input.sent, input.sent, input.internalDate],
    );
    return id;
  };

  it('SPEC-3/AC-17: alias gửi thư tới 4 người nhận To: dòng Sent hiện "To:" 3 người nhận rồi "+1", không có dấu chưa đọc; thư đến có From giả là alias không có trong Sent', async () => {
    const [p, q, r, s] = ['pa', 'qb', 'rc', 'sd'].map(person) as [string, string, string, string];
    await mail({ thread: 'real', from: a.address, to: [p, q, r, s], internalDate: NOW - 2 * MINUTE, sent: true, read: false });
    // Thư đến giả From là alias (không có label SENT, không có cờ sent_by_alias): ở Inbox, không bao giờ ở Sent.
    await mail({ thread: 'spoof', from: a.address.toUpperCase(), to: [a.address], internalDate: NOW - MINUTE, sent: false });

    const { threads } = await list('sent');
    expect(threads.map((row) => row.threadId)).toEqual(['real']);
    const row = threads[0]!;
    expect(row.recipients).toEqual([p, q, r]);
    expect(row.moreRecipients).toBe(1);
    expect(row.unread).toBe(false);
    expect(row.subject).toBe('Tieu de m1');
    expect(row.messageCount).toBe(1);
    // Dòng Sent hiện người nhận thay cho người gửi.
    expect(row.senders).toEqual([]);
    expect((await list('inbox')).threads.map((inboxRow) => inboxRow.threadId)).toEqual(['spoof']);
  });

  it('SPEC-3/AC-94: alias gửi thư To X, Y, Z, Cc C, Bcc B: dòng Sent hiện "To:" X, Y, Z không có "+N", C và B không có trên dòng', async () => {
    const [x, y, z, c, b] = ['xx', 'yy', 'zz', 'cc', 'bb'].map(person) as [string, string, string, string, string];
    await mail({ thread: 'th', from: a.address, to: [x, y, z], cc: [c], bcc: [b], internalDate: NOW - MINUTE, sent: true });

    const row = (await list('sent')).threads[0]!;
    expect(row.recipients).toEqual([x, y, z]);
    expect(row.moreRecipients).toBe(0);
    const text = JSON.stringify(row);
    expect(text).not.toContain(c);
    expect(text).not.toContain(b);
  });

  it('SPEC-3/AC-17: hội thoại có nhiều thư alias gửi: người nhận xếp từ thư cũ tới mới, mỗi người một lần dù viết hoa khác nhau; view khác không có người nhận', async () => {
    const [p, q, r, s] = ['pa', 'qb', 'rc', 'sd'].map(person) as [string, string, string, string];
    await mail({ thread: 'th', from: a.address, to: [p, q], internalDate: NOW - 2 * MINUTE, sent: true });
    await mail({ thread: 'th', from: a.address, to: [q.toUpperCase(), r, s], internalDate: NOW - MINUTE, sent: true });
    await mail({ thread: 'in', from: person('other'), to: [a.address], internalDate: NOW, sent: false });

    const row = (await list('sent')).threads[0]!;
    expect(row.recipients).toEqual([p, q, r]);
    expect(row.moreRecipients).toBe(1);
    expect(row.messageCount).toBe(2);
    for (const inboxRow of (await list('inbox')).threads) {
      expect(inboxRow.recipients).toBeUndefined();
      expect(inboxRow.moreRecipients).toBeUndefined();
    }
  });
});
