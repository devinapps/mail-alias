import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { HistoryProcessor } from '../../src/mail-index/history-processor';
import { MailIndexRepository } from '../../src/mail-index/mail-index.repository';
import { StateWriter } from '../../src/mail-index/state-writer';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-07, DSN-1/CMP-07, DSN-1/RZ-50: SPAM xuất hiện ở history sau khi thư đã có trạng thái, trên PostgreSQL thật và máy chủ Gmail giả.
const OUTSIDE = testAddress('outside');

interface StateRow {
  alias_id: string;
  gmail_message_id: string;
  read: boolean;
  sent_by_alias: boolean;
  view: string;
  view_before_trash: string | null;
  entered_view_at: Date;
}

describe('SPAM đến sau khi thư đã có trạng thái (PLAN-4/TK-07)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let processor: HistoryProcessor;
  let hub: MailHubFixture;
  let a: { id: string; address: string };
  let b: { id: string; address: string };
  // Mốc history của lần xử lý gần nhất, như người gọi (TK-08) lưu lại.
  let cursor: string;

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'spam-after-arrival-'));
    for (const file of ['0001_hub_account.sql', '0006_import_staged.sql', '0007_mail.sql']) {
      copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    }
    await runMigrations(pool, { dir });
  }, 240_000);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
    await fake.stop();
  }, 120_000);

  beforeEach(async () => {
    await pool.query('TRUNCATE alias_message_state, message_index, message_ownership, import_run, account, hub CASCADE');
    fake.reset();
    hub = await seedMailHub(pool, fake);
    cursor = hub.mailbox.historyId;
    const client = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl });
    processor = new HistoryProcessor(pool, client, new MailIndexRepository(), new StateWriter());
    const first = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-a') })).account;
    const second = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-b') })).account;
    a = { id: first.id, address: first.address };
    b = { id: second.id, address: second.address };
  });

  const run = async () => {
    const result = await processor.processHistory({ id: hub.hubId, address: hub.address }, cursor);
    cursor = result.historyId;
    return result;
  };

  const statesOf = async (): Promise<StateRow[]> =>
    (await pool.query<StateRow>('SELECT * FROM alias_message_state ORDER BY gmail_message_id, alias_id')).rows;

  const indexedLabels = async (id: string): Promise<string[]> =>
    (await pool.query<{ labels: string[] }>('SELECT labels FROM message_index WHERE id = $1', [id])).rows[0]!.labels;

  // Alias xóa thư của mình (SPEC-3/R-17): view = trash, view_before_trash = view cũ.
  const trash = (aliasId: string, id: string) =>
    pool.query("UPDATE alias_message_state SET view = 'trash', view_before_trash = 'active' WHERE alias_id = $1 AND gmail_message_id = $2", [aliasId, id]);

  it('SPEC-3/AC-122: m1 vẫn ở Inbox của A và Trash của B sau khi Google gắn SPAM; app gỡ label SPAM', async () => {
    // SPEC-3/R-06: m1 tới A và B cùng hub, không có SPAM lúc tới.
    const m1 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address, b.address] });
    await run();
    await trash(b.id, m1.id);
    const before = await statesOf();
    expect(before.find((row) => row.alias_id === a.id)).toMatchObject({ view: 'active', sent_by_alias: false, read: false });
    expect(before.find((row) => row.alias_id === b.id)).toMatchObject({ view: 'trash', view_before_trash: 'active' });

    // Google gắn SPAM sau đó.
    hub.mailbox.changeLabels(m1.id, ['SPAM'], []);
    expect(hub.mailbox.message(m1.id)!.labelIds).toContain('SPAM');
    fake.calls.length = 0;

    await run();

    // App gỡ label SPAM khỏi m1 qua client Gmail, đúng một lời gọi modify.
    expect(fake.callCount('messages.modify')).toBe(1);
    expect(hub.mailbox.message(m1.id)!.labelIds).not.toContain('SPAM');
    // Không dòng trạng thái nào đổi: m1 vẫn ở Inbox của A (không ở Spam của A), vẫn ở Trash của B.
    const after = await statesOf();
    expect(after).toEqual(before);
    expect(after.filter((row) => row.alias_id === a.id && row.view === 'spam')).toEqual([]);
    expect(after.find((row) => row.alias_id === a.id)).toMatchObject({ view: 'active', sent_by_alias: false });
    expect(after.find((row) => row.alias_id === b.id)).toMatchObject({ view: 'trash', view_before_trash: 'active' });
    // Chỉ mục phản ánh label hiện tại của Gmail.
    expect(await indexedLabels(m1.id)).not.toContain('SPAM');

    // Lần xử lý kế tiếp không còn gì để làm.
    fake.calls.length = 0;
    await run();
    expect(fake.callCount('messages.modify')).toBe(0);
  });

  it('SPEC-3/AC-122: thư đã có trạng thái nằm lại trong cùng cửa sổ history (hai tiến trình đọc chung một mốc) vẫn được gỡ SPAM, view không đổi', async () => {
    // Tiến trình 1 đã xử lý m1 và lưu mốc; tiến trình 2 (job ở worker) còn đọc mốc cũ nên thấy m1 ở cả messageAdded và labelAdded.
    const staleCursor = cursor;
    const m1 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    await run();
    hub.mailbox.changeLabels(m1.id, ['SPAM'], []);
    const before = await statesOf();
    fake.calls.length = 0;

    await processor.processHistory({ id: hub.hubId, address: hub.address }, staleCursor);

    expect(hub.mailbox.message(m1.id)!.labelIds).not.toContain('SPAM');
    expect(await statesOf()).toEqual(before);
    expect(before.find((row) => row.alias_id === a.id)).toMatchObject({ view: 'active' });
  });

  it('SPEC-3/AC-104: thư mới tới hội thoại alias đã xóa vào Inbox chưa đọc, thư cũ giữ Trash', async () => {
    // SPEC-3/R-17: hội thoại H của A đã ở Trash.
    const old1 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], threadId: 'thread-h', internalDate: 1_790_000_001_000 });
    const old2 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], threadId: 'thread-h', internalDate: 1_790_000_002_000 });
    await run();
    await trash(a.id, old1.id);
    await trash(a.id, old2.id);

    // Thư mới từ X tới A trong H.
    const fresh = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], threadId: 'thread-h', internalDate: 1_790_000_003_000 });
    await run();

    const byId = new Map((await statesOf()).map((row) => [row.gmail_message_id, row]));
    expect(byId.get(fresh.id)).toMatchObject({ alias_id: a.id, view: 'active', sent_by_alias: false, read: false, view_before_trash: null });
    expect(byId.get(fresh.id)!.entered_view_at.getTime()).toBe(1_790_000_003_000);
    expect(byId.get(old1.id)).toMatchObject({ view: 'trash', view_before_trash: 'active' });
    expect(byId.get(old2.id)).toMatchObject({ view: 'trash', view_before_trash: 'active' });
  });

  it('DSN-1/RZ-50: thư chưa có trạng thái nào (không thuộc alias nào) giữ nguyên label SPAM', async () => {
    const stray = deliverMail(hub.mailbox, { from: OUTSIDE, to: [OUTSIDE] });
    await run();
    expect(await statesOf()).toEqual([]);

    hub.mailbox.changeLabels(stray.id, ['SPAM'], []);
    fake.calls.length = 0;
    await run();

    expect(fake.callCount('messages.modify')).toBe(0);
    expect(hub.mailbox.message(stray.id)!.labelIds).toContain('SPAM');
  });

  it('DSN-1/RZ-50: thư đã ở Spam của alias, Google gắn SPAM lại: gỡ label, vẫn spam', async () => {
    // SPEC-3/R-06: spam chỉ xác định lúc tới; thư tới với SPAM ở view spam của A.
    const m = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], labelIds: ['SPAM', 'UNREAD'] });
    await run();
    expect(hub.mailbox.message(m.id)!.labelIds).toContain('SPAM');
    hub.mailbox.changeLabels(m.id, [], ['SPAM']);
    hub.mailbox.changeLabels(m.id, ['SPAM'], []);
    const before = await statesOf();
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ view: 'spam' });

    await run();

    expect(hub.mailbox.message(m.id)!.labelIds).not.toContain('SPAM');
    expect(await statesOf()).toEqual(before);
  });

  it('SPEC-3/R-06: thư không SPAM lúc tới rồi Google gắn SPAM trước khi history được xử lý vào Inbox, nhãn SPAM bị gỡ', async () => {
    // Push trễ hoặc nhiều push gộp: nhãn hiện tại có SPAM nhưng record messagesAdded cho nhãn lúc tới (không SPAM).
    const m = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    hub.mailbox.changeLabels(m.id, ['SPAM'], []);
    fake.calls.length = 0;

    await run();

    // SPEC-3/R-06: spam chỉ xác định lúc thư tới; Google gắn SPAM sau đó thì app gỡ nhãn và view là active.
    expect(await statesOf()).toMatchObject([{ view: 'active', read: false, sent_by_alias: false }]);
    expect(fake.callCount('messages.modify')).toBe(1);
    expect(hub.mailbox.message(m.id)!.labelIds).not.toContain('SPAM');
    expect(await indexedLabels(m.id)).not.toContain('SPAM');
  });

  it('SPEC-3/R-06: thư có SPAM lúc tới (record messagesAdded mang SPAM) vào Spam và giữ nhãn SPAM', async () => {
    const m = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], labelIds: ['SPAM', 'UNREAD'] });
    fake.calls.length = 0;

    await run();

    expect(await statesOf()).toMatchObject([{ view: 'spam' }]);
    expect(fake.callCount('messages.modify')).toBe(0);
    expect(hub.mailbox.message(m.id)!.labelIds).toContain('SPAM');
  });

  it('SPEC-3/R-06: record messagesAdded không mang labelIds thì rơi về nhãn hiện tại của Gmail', async () => {
    class NoArrivalLabels extends GmailMailClient {
      override async listHistory(...args: Parameters<GmailMailClient['listHistory']>) {
        const page = await super.listHistory(...args);
        for (const record of page.history ?? []) for (const added of record.messagesAdded ?? []) delete added.message.labelIds;
        return page;
      }
    }
    processor = new HistoryProcessor(pool, new NoArrivalLabels({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl }), new MailIndexRepository(), new StateWriter());
    const m = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    hub.mailbox.changeLabels(m.id, ['SPAM'], []);

    await run();

    // Không biết nhãn lúc tới: trạng thái đầu theo nhãn hiện tại, không gỡ SPAM.
    expect(await statesOf()).toMatchObject([{ view: 'spam' }]);
    expect(hub.mailbox.message(m.id)!.labelIds).toContain('SPAM');
  });
});
