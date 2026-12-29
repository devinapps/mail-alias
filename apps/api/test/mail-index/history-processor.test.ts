import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PG_POOL } from '../../src/db/db.module';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { ThreadListRepository } from '../../src/mail/thread-list.repository';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { HistoryProcessor } from '../../src/mail-index/history-processor';
import { MailIndexRepository } from '../../src/mail-index/mail-index.repository';
import { MailIndexModule } from '../../src/mail-index/mail-index.module';
import { StateWriter } from '../../src/mail-index/state-writer';
import { seedHub, testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-06, DSN-1/CMP-07: chỉ mục từ history Gmail, chạy trên PostgreSQL thật và máy chủ Gmail giả của TK-01.
const OUTSIDE = testAddress('outside');
const LIST = testAddress('list');

interface StateRow {
  alias_id: string;
  gmail_message_id: string;
  read: boolean;
  sent_by_alias: boolean;
  view: string;
  view_before_trash: string | null;
  entered_view_at: Date;
}

describe('chỉ mục từ history Gmail (PLAN-4/TK-06)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let processor: HistoryProcessor;
  let hub: MailHubFixture;
  let startHistoryId: string;
  let a: { id: string; address: string };
  let b: { id: string; address: string };

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'history-processor-'));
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
    startHistoryId = hub.mailbox.historyId;
    const client = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl });
    processor = new HistoryProcessor(pool, client, new MailIndexRepository(), new StateWriter());
    const first = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-a') })).account;
    const second = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-b') })).account;
    a = { id: first.id, address: first.address };
    b = { id: second.id, address: second.address };
  });

  const run = () => processor.processHistory({ id: hub.hubId, address: hub.address }, startHistoryId);

  const statesOf = async (aliasId: string): Promise<StateRow[]> =>
    (await pool.query<StateRow>('SELECT * FROM alias_message_state WHERE alias_id = $1 ORDER BY gmail_message_id', [aliasId])).rows;

  it('SPEC-3/AC-01: thư từ ngoài tới B giả From là A không vào view nào của A', async () => {
    // SPEC-3/R-01: From của thư đến không bao giờ được xét.
    const forged = deliverMail(hub.mailbox, { from: a.address, to: [b.address] });

    await run();

    expect(await statesOf(a.id)).toEqual([]);
    const forB = await statesOf(b.id);
    expect(forB.map((row) => row.gmail_message_id)).toEqual([forged.id]);
    expect(forB[0]).toMatchObject({ view: 'active', read: false, sent_by_alias: false });
    // Chỉ mục vẫn có thư (thuộc hub), nhưng không có dòng trạng thái cho A.
    const indexed = await pool.query('SELECT id FROM message_index WHERE hub_id = $1', [hub.hubId]);
    expect(indexed.rows).toEqual([{ id: forged.id }]);
  });

  it('SPEC-3/AC-03: thư chuyển tiếp chỉ nêu A trong Delivered-To nằm trong Inbox của A', async () => {
    const forwarded = deliverMail(hub.mailbox, { from: OUTSIDE, to: [LIST], deliveredTo: [a.address] });

    await run();

    const forA = await statesOf(a.id);
    expect(forA).toHaveLength(1);
    expect(forA[0]).toMatchObject({ gmail_message_id: forwarded.id, view: 'active', read: false, sent_by_alias: false });
    expect(await statesOf(b.id)).toEqual([]);
    const indexed = await pool.query('SELECT to_addresses, cc_addresses, delivered_to FROM message_index WHERE id = $1', [forwarded.id]);
    expect(indexed.rows).toEqual([{ to_addresses: [LIST], cc_addresses: [], delivered_to: [a.address] }]);
  });

  // Google Groups đổi From của người gửi có DMARC chặt thành địa chỉ nhóm (chính là alias), và Gmail của hub gắn SENT cho bản đó.
  it.each(['X-Original-From', 'X-Original-Sender', 'List-ID'])('SPEC-3/AC-17: thư Groups đổi From thành A (có %s) vào Inbox của A, không vào Sent', async (header) => {
    const relayed = deliverMail(hub.mailbox, {
      from: a.address,
      to: [a.address],
      labelIds: ['SENT', 'INBOX', 'UNREAD'],
      extraHeaders: { [header]: OUTSIDE },
    });

    await run();

    const forA = await statesOf(a.id);
    expect(forA).toHaveLength(1);
    expect(forA[0]).toMatchObject({ gmail_message_id: relayed.id, view: 'active', read: false, sent_by_alias: false });
    const indexed = await pool.query('SELECT from_address FROM message_index WHERE id = $1', [relayed.id]);
    expect(indexed.rows).toEqual([{ from_address: null }]);
  });

  it('SPEC-3/AC-88: m1 ở Inbox chưa đọc, m2 ở Sent đã đọc, m3 ở Spam', async () => {
    const m1 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], internalDate: 1_790_000_001_000 });
    const m2 = deliverMail(hub.mailbox, {
      from: a.address,
      to: [OUTSIDE],
      labelIds: ['SENT'],
      internalDate: 1_790_000_002_000,
    });
    const m3 = deliverMail(hub.mailbox, {
      from: OUTSIDE,
      to: [a.address],
      labelIds: ['SPAM', 'UNREAD'],
      internalDate: 1_790_000_003_000,
    });

    const result = await run();

    const byId = new Map((await statesOf(a.id)).map((row) => [row.gmail_message_id, row]));
    expect(byId.size).toBe(3);
    expect(byId.get(m1.id)).toMatchObject({ view: 'active', read: false, sent_by_alias: false });
    expect(byId.get(m2.id)).toMatchObject({ view: 'active', read: true, sent_by_alias: true });
    expect(byId.get(m3.id)).toMatchObject({ view: 'spam', sent_by_alias: false });
    // DM-30: thời điểm vào view là thời điểm hub nhận thư, không phải giờ chèn dòng.
    expect(byId.get(m1.id)!.entered_view_at.getTime()).toBe(1_790_000_001_000);
    expect(byId.get(m3.id)!.entered_view_at.getTime()).toBe(1_790_000_003_000);
    expect(result).toEqual({ historyId: hub.mailbox.historyId, indexed: 3 });

    // message_index: id, thread_id, hub, internalDate, địa chỉ đã tách, label; From chỉ lưu khi có SENT.
    const index = await pool.query(
      'SELECT id, thread_id, internal_date::text AS internal_date, to_addresses, labels, from_address FROM message_index WHERE hub_id = $1 ORDER BY internal_date',
      [hub.hubId],
    );
    expect(index.rows).toEqual([
      { id: m1.id, thread_id: m1.threadId, internal_date: '1790000001000', to_addresses: [a.address], labels: ['INBOX', 'UNREAD'], from_address: null },
      { id: m2.id, thread_id: m2.threadId, internal_date: '1790000002000', to_addresses: [OUTSIDE], labels: ['SENT'], from_address: a.address },
      { id: m3.id, thread_id: m3.threadId, internal_date: '1790000003000', to_addresses: [a.address], labels: ['SPAM', 'UNREAD'], from_address: null },
    ]);
  });

  it('SPEC-3/R-06: alias gửi thư cho chính nó thì thư chỉ ở Sent, đã đọc, không vào Inbox (quyết định của owner: một dòng một cờ mỗi thư và alias)', async () => {
    const self = deliverMail(hub.mailbox, { from: a.address, to: [a.address], labelIds: ['SENT'] });

    await run();

    const rows = await statesOf(a.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ gmail_message_id: self.id, sent_by_alias: true, read: true, view: 'active' });
    const repository = new ThreadListRepository(pool);
    expect((await repository.page(a.id, 'inbox')).threads).toEqual([]);
    expect((await repository.page(a.id, 'sent')).threads.map((thread) => thread.messageIds)).toEqual([[self.id]]);
  });

  it('SPEC-3/R-02: so khớp từng địa chỉ đã tách, không phân biệt hoa thường, không so chuỗi con', async () => {
    const [local, domain] = a.address.split('@');
    const upper = deliverMail(hub.mailbox, { from: OUTSIDE, to: [`"Ten, A" <${a.address.toUpperCase()}>`] });
    deliverMail(hub.mailbox, { from: OUTSIDE, to: [`x${local}@${domain}`], cc: [`${local}@${domain}.vn`] });

    await run();

    expect((await statesOf(a.id)).map((row) => row.gmail_message_id)).toEqual([upper.id]);
  });

  it('SPEC-3/R-01: alias nhận qua Cc và alias của hub khác không được dựng trạng thái', async () => {
    // Hub khác chỉ có dòng trong DB: máy chủ giả chỉ có một hộp thư nên `me` không mơ hồ.
    const otherHubId = await seedHub(pool);
    const stranger = (await seedMailAlias(pool, otherHubId, { address: testAddress('stranger') })).account;
    const message = deliverMail(hub.mailbox, { from: OUTSIDE, to: [LIST], cc: [b.address, stranger.address] });

    await run();

    expect((await statesOf(b.id)).map((row) => row.gmail_message_id)).toEqual([message.id]);
    expect(await statesOf(stranger.id)).toEqual([]);
  });

  it('DSN-1/RZ-45: alias có bản ghi sở hữu nhận thư dù không có trong header, chưa đọc', async () => {
    const message = deliverMail(hub.mailbox, { from: OUTSIDE, to: [LIST] });
    await pool.query("INSERT INTO message_ownership (alias_id, gmail_message_id, source) VALUES ($1, $2, 'same_hub_send')", [b.id, message.id]);

    await run();

    expect(await statesOf(a.id)).toEqual([]);
    const forB = await statesOf(b.id);
    expect(forB).toHaveLength(1);
    expect(forB[0]).toMatchObject({ view: 'active', read: false, sent_by_alias: false });
  });

  it('DSN-1/RZ-50: thư đã có trạng thái giữ nguyên khi lập chỉ mục lại, kể cả khi sau đó có thêm SPAM', async () => {
    const message = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address] });
    await run();
    await pool.query('UPDATE alias_message_state SET read = true WHERE alias_id = $1', [a.id]);
    hub.mailbox.changeLabels(message.id, ['SPAM'], []);

    await processor.indexMessages({ id: hub.hubId, address: hub.address }, [message.id]);

    const [row] = await statesOf(a.id);
    expect(row).toMatchObject({ read: true, view: 'active' });
    const labels = await pool.query('SELECT labels FROM message_index WHERE id = $1', [message.id]);
    expect(labels.rows[0]).toEqual({ labels: ['INBOX', 'UNREAD', 'SPAM'] });
  });

  it('MailIndexModule dựng được HistoryProcessor từ pool và client Gmail', async () => {
    const client = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl });
    @Global()
    @Module({ providers: [{ provide: PG_POOL, useValue: pool }], exports: [PG_POOL] })
    class PoolStub {}
    @Module({ providers: [{ provide: GmailMailClient, useValue: client }], exports: [GmailMailClient] })
    class GoogleStub {}
    @Module({ imports: [PoolStub, MailIndexModule.register(GoogleStub)] })
    class Root {}

    const context = await NestFactory.createApplicationContext(Root, { logger: false });
    try {
      expect(context.get(HistoryProcessor, { strict: false })).toBeInstanceOf(HistoryProcessor);
    } finally {
      await context.close();
    }
  });
});
