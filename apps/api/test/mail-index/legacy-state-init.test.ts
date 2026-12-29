import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { withTransaction } from '../../src/db/transaction';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { LegacyStateInit } from '../../src/mail-index/legacy-state-init';
import { PurgeJob } from '../../src/mail/purge.job';
import { applyTransitions } from '../../src/mail/thread-state.machine';
import { testAddress } from '../support/accounts';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-57, DSN-1/RZ-75: chuyển trạng thái mail từ app cũ, trên PostgreSQL thật và máy chủ Gmail giả.
const OUTSIDE = testAddress('outside');
const DAY = 24 * 60 * 60 * 1000;

interface StateRow {
  alias_id: string;
  gmail_message_id: string;
  read: boolean;
  view: string;
}

describe('Khởi tạo trạng thái mail từ app cũ (PLAN-4/TK-57)', () => {
  const fake = new FakeGmail();
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let hub: MailHubFixture;
  let init: LegacyStateInit;
  let a: { id: string; address: string };
  let b: { id: string; address: string };

  beforeAll(async () => {
    await fake.start();
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'legacy-state-init-'));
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
    const client = new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl });
    init = new LegacyStateInit(pool, client);
    const first = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-a') })).account;
    const second = (await seedMailAlias(pool, hub.hubId, { address: testAddress('alias-b') })).account;
    a = { id: first.id, address: first.address };
    b = { id: second.id, address: second.address };
  });

  const statesOf = async (aliasId: string): Promise<Map<string, StateRow>> =>
    new Map(
      (await pool.query<StateRow>('SELECT alias_id, gmail_message_id, read, view FROM alias_message_state WHERE alias_id = $1', [aliasId])).rows.map((row) => [
        row.gmail_message_id,
        row,
      ]),
    );

  it('SPEC-3/AC-84: t1 chưa đọc, t2 đã đọc, t3 và t4 ở Imported của cả A và B, label SPAM và TRASH đã gỡ', async () => {
    const to = [a.address, b.address];
    const t1 = deliverMail(hub.mailbox, { from: OUTSIDE, to, labelIds: ['INBOX', 'UNREAD'] });
    const t2 = deliverMail(hub.mailbox, { from: OUTSIDE, to, labelIds: ['INBOX'] });
    const t3 = deliverMail(hub.mailbox, { from: OUTSIDE, to, labelIds: ['SPAM'] });
    const t4 = deliverMail(hub.mailbox, { from: OUTSIDE, to, labelIds: ['TRASH'] });

    await init.run(new Date('2026-11-15T00:00:00Z'));

    for (const alias of [a, b]) {
      const states = await statesOf(alias.id);
      expect(states.get(t1.id)).toMatchObject({ read: false, view: 'active' });
      expect(states.get(t2.id)).toMatchObject({ read: true, view: 'active' });
      expect(states.get(t3.id)).toMatchObject({ view: 'imported' });
      expect(states.get(t4.id)).toMatchObject({ view: 'imported' });
      expect([...states.values()].filter((row) => row.view === 'spam' || row.view === 'trash')).toEqual([]);
    }
    expect(hub.mailbox.message(t3.id)!.labelIds).not.toContain('SPAM');
    expect(hub.mailbox.message(t4.id)!.labelIds).not.toContain('TRASH');
  });

  it('SPEC-3/AC-84 gặp 429 ở list, batch và modify: chờ theo Retry-After rồi thử lại, kết quả như không có lỗi; 429 liên tục thì dừng sau số lần tối đa', async () => {
    const to = [a.address, b.address];
    const t1 = deliverMail(hub.mailbox, { from: OUTSIDE, to, labelIds: ['INBOX', 'UNREAD'] });
    const t3 = deliverMail(hub.mailbox, { from: OUTSIDE, to, labelIds: ['SPAM'] });
    const waits: number[] = [];
    const retrying = new LegacyStateInit(pool, new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl }), {
      sleep: async (ms) => {
        waits.push(ms);
      },
      maxAttempts: 4,
    });
    fake.failNext('messages.list', { status: 429, retryAfterSeconds: 2 });
    fake.failNext('batch', { status: 429 }, { status: 429 });
    fake.failNext('messages.modify', { status: 429, retryAfterSeconds: 3 });

    await retrying.run(new Date('2026-11-15T00:00:00Z'));

    for (const alias of [a, b]) {
      const states = await statesOf(alias.id);
      expect(states.get(t1.id)).toMatchObject({ read: false, view: 'active' });
      expect(states.get(t3.id)).toMatchObject({ view: 'imported' });
    }
    expect(hub.mailbox.message(t3.id)!.labelIds).not.toContain('SPAM');
    // Retry-After được tôn trọng; không có header thì chờ lũy tiến, mỗi lần chờ không ngắn hơn lần trước.
    expect(waits).toContain(2000);
    expect(waits).toContain(3000);
    const noHeader = waits.slice(waits.indexOf(2000) + 1, waits.indexOf(2000) + 3);
    expect(noHeader).toHaveLength(2);
    expect(noHeader[1]!).toBeGreaterThanOrEqual(noHeader[0]!);

    // 429 liên tục: dừng sau maxAttempts lần, báo lỗi 429 gốc, không vòng lặp vô hạn.
    fake.reset();
    hub = await seedMailHub(pool, fake);
    const hardWaits: number[] = [];
    const stubborn = new LegacyStateInit(pool, new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl }), {
      sleep: async (ms) => {
        hardWaits.push(ms);
      },
      maxAttempts: 3,
    });
    fake.failNext('messages.list', { status: 429 }, { status: 429 }, { status: 429 }, { status: 429 });
    await expect(stubborn.run(new Date('2026-11-15T00:00:00Z'))).rejects.toMatchObject({ status: 429 });
    expect(hardWaits).toHaveLength(2);
  });

  it('SPEC-3/AC-84 lấy metadata theo lô nhỏ và nghỉ giữa các lô để không vượt hạn mức Gmail: 5 thư, lô 2 thư, nghỉ 700ms giữa 3 lô', async () => {
    const to = [a.address, b.address];
    for (let i = 0; i < 5; i += 1) deliverMail(hub.mailbox, { from: OUTSIDE, to, labelIds: ['INBOX'] });
    const waits: number[] = [];
    const paced = new LegacyStateInit(pool, new GmailMailClient({ getAccessToken: async () => 'token-test' }, { baseUrl: fake.baseUrl }), {
      sleep: async (ms) => {
        waits.push(ms);
      },
      batchSize: 2,
      pauseMs: 700,
    });

    await paced.run(new Date('2026-11-15T00:00:00Z'));

    expect(fake.callCount('batch')).toBe(3);
    expect(waits).toEqual([700, 700]);
    expect([...(await statesOf(a.id)).values()]).toHaveLength(5);
    expect([...(await statesOf(b.id)).values()]).toHaveLength(5);
  });

  it('SPEC-3/AC-17: thư Groups đổi From thành A được khởi tạo là thư đến, không phải thư A đã gửi', async () => {
    const relayed = deliverMail(hub.mailbox, { from: a.address, to: [a.address], labelIds: ['SENT'], extraHeaders: { 'X-Original-From': OUTSIDE } });

    await init.run(new Date());

    const { rows } = await pool.query('SELECT sent_by_alias FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2', [a.id, relayed.id]);
    expect(rows).toEqual([{ sent_by_alias: false }]);
  });

  it('SPEC-3/AC-121: Restore với m1 và Not spam với m3 bị từ chối; lúc t0 + 31 ngày m1 và m3 vẫn ở Imported của A', async () => {
    const t0 = new Date('2026-11-15T00:00:00Z');
    const m1 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], labelIds: ['TRASH'] });
    const m3 = deliverMail(hub.mailbox, { from: OUTSIDE, to: [a.address], labelIds: ['SPAM'] });

    await init.run(t0);

    const restore = await withTransaction(pool, (tx) => applyTransitions(tx, a.id, [m1.id], 'restore', t0));
    const notSpam = await withTransaction(pool, (tx) => applyTransitions(tx, a.id, [m3.id], 'notSpam', t0));
    expect(restore[0]!.result).toEqual({ kind: 'refused' });
    expect(notSpam[0]!.result).toEqual({ kind: 'refused' });

    await new PurgeJob(pool).purge(new Date(t0.getTime() + 31 * DAY));

    const states = await statesOf(a.id);
    expect(states.get(m1.id)).toMatchObject({ view: 'imported' });
    expect(states.get(m3.id)).toMatchObject({ view: 'imported' });
    expect(hub.mailbox.message(m1.id)!.labelIds).not.toContain('TRASH');
    expect(hub.mailbox.message(m3.id)!.labelIds).not.toContain('SPAM');
  });
});
