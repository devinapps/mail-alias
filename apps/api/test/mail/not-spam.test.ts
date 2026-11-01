import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ThreadActionsService } from '../../src/mail/thread-actions.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-27, DSN-1/API-68, API-69, RZ-62: Not spam và chuyển về Inbox ở mức hội thoại, chỉ thư của alias ở view hiện tại.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;
type View = 'active' | 'spam' | 'trash' | 'imported' | 'purged';

describe('POST not-spam, move-to-inbox (PLAN-4/TK-27)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let a: { id: string; cookie: string };
  let b: { id: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    // AppModule có client Gmail thật: gắn client trỏ máy chủ Gmail giả để bước label chạy.
    (harness.app.get(ThreadActionsService) as unknown as { client: GmailMailClient }).client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    hub = await seedMailHub(pool, fake);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('TRUNCATE alias_message_state, message_index');
    hub = await seedMailHub(pool, fake);
    a = await login('alias-a');
    b = await login('alias-b');
  });

  const login = async (label: string) => {
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`${label}-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };
  const mail = async (id: string, thread: string, labelIds: string[], owners: Array<{ who: { id: string }; view: View }>) => {
    deliverMail(hub.mailbox, { id, threadId: thread, from: testAddress('nguoi-gui'), to: [hub.address], labelIds });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, id, thread, NOW]);
    for (const { who, view } of owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at)
         VALUES ($1, $2, false, false, $3, $4, to_timestamp($5 / 1000.0))`,
        [who.id, id, view, view === 'trash' ? 'active' : null, NOW],
      );
    }
  };
  const post = (who: { cookie: string }, path: string, body?: unknown) =>
    fetch(`${harness.baseUrl}/api/mail/threads/${path}`, {
      method: 'POST',
      headers: { cookie: who.cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const views = async (who: { id: string }): Promise<Record<string, View>> => {
    const { rows } = await pool.query<{ id: string; view: View }>('SELECT gmail_message_id AS id, view FROM alias_message_state WHERE alias_id = $1 ORDER BY 1', [who.id]);
    return Object.fromEntries(rows.map((row) => [row.id, row.view]));
  };
  const labels = (id: string) => [...(hub.mailbox.message(id)?.labelIds ?? [])].sort();

  it('SPEC-3/AC-37 hội thoại ở Spam: Not spam đưa về Inbox và gỡ label SPAM; gọi lần nữa khi không ở Spam trả 409', async () => {
    await mail('m1', 't1', ['SPAM'], [{ who: a, view: 'spam' }]);
    const response = await post(a, 't1/not-spam');
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(await views(a)).toEqual({ m1: 'active' });
    expect(labels('m1')).toEqual([]);
    expect((await post(a, 't1/not-spam')).status).toBe(409);
    expect(await views(a)).toEqual({ m1: 'active' });
  });

  it('SPEC-3/AC-13 A chọn Not spam: thư về Inbox của A và vẫn ở Spam của B', async () => {
    await mail('m1', 't1', ['SPAM'], [{ who: a, view: 'spam' }, { who: b, view: 'spam' }]);
    expect((await post(a, 't1/not-spam')).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'active' });
    expect(await views(b)).toEqual({ m1: 'spam' });
  });

  it('SPEC-3/AC-120 hội thoại có Imported, Inbox, Spam: xóa từ Inbox rồi Not spam từ Spam chỉ áp thư đang ở view hiện tại', async () => {
    await mail('m1', 't1', [], [{ who: a, view: 'imported' }]);
    await mail('m2', 't1', [], [{ who: a, view: 'active' }]);
    await mail('m3', 't1', ['SPAM'], [{ who: a, view: 'spam' }]);
    expect((await post(a, 't1/trash', { view: 'inbox' })).status).toBe(200);
    expect(await views(a)).toEqual({ m1: 'imported', m2: 'trash', m3: 'spam' });
    expect((await post(a, 't1/not-spam')).status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'imported', m2: 'trash', m3: 'active' });
  });

  it('DSN-1/API-69 move-to-inbox: thư Imported về Inbox; 409 khi không ở Imported; id của alias khác 404', async () => {
    await mail('m1', 't1', [], [{ who: a, view: 'imported' }]);
    await mail('m2', 't2', [], [{ who: a, view: 'active' }]);
    expect((await post(b, 't1/move-to-inbox')).status).toBe(404);
    expect((await post(a, 't2/move-to-inbox')).status).toBe(409);
    const response = await post(a, 't1/move-to-inbox');
    expect(response.status).toBe(204);
    expect(await views(a)).toEqual({ m1: 'active', m2: 'active' });
  });

  it('DSN-1/API-68 Not spam khi Gmail lỗi: rollback, 503, thư vẫn ở Spam', async () => {
    await mail('m1', 't1', ['SPAM'], [{ who: a, view: 'spam' }]);
    fake.failNext('messages.modify', { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 });
    expect((await post(a, 't1/not-spam')).status).toBe(503);
    expect(await views(a)).toEqual({ m1: 'spam' });
  });
});
