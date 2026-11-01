import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ThreadActionsService } from '../../src/mail/thread-actions.service';
import { trashLabelChange } from '../../src/mail/trash-labels';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-26, SPEC-3/R-17, DSN-1/RZ-61: label TRASH và SPAM chung của Gmail theo bảng quyết định, qua client Gmail (hộp thư hub giả).
const PASSWORD = 'Aa1!aaaa';

describe('bảng quyết định label chung (SPEC-3/R-17)', () => {
  it('SPEC-3/AC-100 xóa: chỉ gắn TRASH khi mọi alias sở hữu đã xóa', () => {
    expect(trashLabelChange({ event: 'delete', fromSpam: false, allOwnersDeleted: false })).toEqual({ add: [], remove: [] });
    expect(trashLabelChange({ event: 'delete', fromSpam: false, allOwnersDeleted: true })).toEqual({ add: ['TRASH'], remove: [] });
  });
  it('SPEC-3/AC-124 Restore hay Undo luôn gỡ TRASH', () => {
    expect(trashLabelChange({ event: 'restore', fromSpam: false, allOwnersDeleted: false })).toEqual({ add: [], remove: ['TRASH'] });
  });
  it('SPEC-3/AC-132 xóa từ Spam gỡ SPAM rồi áp bảng TRASH', () => {
    expect(trashLabelChange({ event: 'delete', fromSpam: true, allOwnersDeleted: true })).toEqual({ add: ['TRASH'], remove: ['SPAM'] });
    expect(trashLabelChange({ event: 'delete', fromSpam: true, allOwnersDeleted: false })).toEqual({ add: [], remove: ['SPAM'] });
  });
});

describe('label TRASH và SPAM qua trash, restore, undo (PLAN-4/TK-26)', () => {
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
    // AppModule chưa có client Gmail (nối Google thuộc PLAN-3): test gắn client thật trỏ tới máy chủ Gmail giả.
    const service = harness.app.get(ThreadActionsService);
    (service as unknown as { client: GmailMailClient }).client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('TRUNCATE alias_message_state, message_index');
    hub = await seedMailHub(pool, fake);
    a = await login(`alias-a-${(sequence += 1)}`);
    b = await login(`alias-b-${(sequence += 1)}`);
  });

  const login = async (label: string) => {
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`${label}-${Date.now()}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return { id: account.id, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  };
  // Thư m1 trong hộp thư hub giả (label đã cho) và dòng trạng thái của từng alias.
  const mail = async (labelIds: string[], owners: Array<{ id: string }>, state: 'active' | 'spam' = 'active') => {
    deliverMail(hub.mailbox, { id: 'm1', threadId: 't1', labelIds, from: testAddress('nguoi-gui'), to: [hub.address] });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, 'm1', 't1', 1_800_000_000_000]);
    for (const owner of owners) {
      await pool.query(
        `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at) VALUES ($1, 'm1', true, false, $2, NULL, now())`,
        [owner.id, state],
      );
    }
  };
  const post = (who: { cookie: string }, path: string, body?: unknown) =>
    fetch(`${harness.baseUrl}/api/mail/${path}`, {
      method: 'POST',
      headers: { cookie: who.cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const trash = async (who: { cookie: string }, from: 'inbox' | 'spam' = 'inbox') => {
    const response = await post(who, 'threads/t1/trash', { view: from });
    expect(response.status).toBe(200);
    return ((await response.json()) as { undoToken: string }).undoToken;
  };
  const restore = async (who: { cookie: string }) => expect((await post(who, 'threads/t1/restore')).status).toBe(204);
  const labels = () => [...(hub.mailbox.message('m1')?.labelIds ?? [])].sort();
  const view = async (who: { id: string }) => (await pool.query<{ view: string }>("SELECT view FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = 'm1'", [who.id])).rows[0]?.view;

  it('SPEC-3/AC-100 A xóa m1 không có TRASH và vẫn ở Inbox của B; B xóa tiếp thì m1 có TRASH', async () => {
    await mail(['INBOX'], [a, b]);
    await trash(a);
    expect(labels()).toEqual(['INBOX']);
    expect(await view(b)).toBe('active');
    await trash(b);
    expect(labels()).toContain('TRASH');
  });

  it('SPEC-3/AC-124 cả hai đã xóa: A Restore gỡ TRASH (vẫn ở Trash của B); A xóa lại thì TRASH trở lại', async () => {
    await mail(['INBOX'], [a, b]);
    await trash(a);
    await trash(b);
    expect(labels()).toContain('TRASH');
    await restore(a);
    expect(labels()).not.toContain('TRASH');
    expect(await view(a)).toBe('active');
    expect(await view(b)).toBe('trash');
    await trash(a);
    expect(labels()).toContain('TRASH');
  });

  it('SPEC-3/AC-125 B Undo sau khi xóa: m1 không còn TRASH, ở Inbox của B, vẫn ở Trash của A', async () => {
    await mail(['INBOX'], [a, b]);
    await trash(a);
    const token = await trash(b);
    expect(labels()).toContain('TRASH');
    expect((await post(b, `undo/${token}`)).status).toBe(204);
    expect(labels()).not.toContain('TRASH');
    expect(await view(b)).toBe('active');
    expect(await view(a)).toBe('trash');
  });

  it('SPEC-3/AC-132 thư chỉ của A ở Spam có label SPAM: A xóa thì không còn SPAM và có TRASH', async () => {
    await mail(['SPAM'], [a], 'spam');
    await trash(a, 'spam');
    expect(await view(a)).toBe('trash');
    expect(labels()).toEqual(['TRASH']);
  });

  it('SPEC-3/AC-133 A và B cùng ở Spam: A xóa gỡ SPAM không gắn TRASH; B xóa gắn TRASH; A Restore gỡ TRASH và về Spam của A', async () => {
    await mail(['SPAM'], [a, b], 'spam');
    await trash(a, 'spam');
    expect(labels()).toEqual([]);
    expect(await view(b)).toBe('spam');
    await trash(b, 'spam');
    expect(labels()).toEqual(['TRASH']);
    await restore(a);
    expect(labels()).toEqual([]);
    expect(await view(a)).toBe('spam');
    expect(await view(b)).toBe('trash');
  });

  it('SPEC-3/R-17 Gmail lỗi khi gắn label: 503 và trạng thái trong app không đổi', async () => {
    await mail(['INBOX'], [a]);
    fake.failNext('messages.modify', { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 });
    expect((await post(a, 'threads/t1/trash', { view: 'inbox' })).status).toBe(503);
    expect(await view(a)).toBe('active');
  });
});
