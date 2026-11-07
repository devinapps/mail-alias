import pino from 'pino';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressLock } from '../../src/provisioning/address-lock';
import { runMigrations } from '../../src/db/migrate';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GoogleNotFoundError } from '../../src/google/google-errors';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import type { TokenProvider } from '../../src/google/token-provider';
import { ReturnToMailboxService } from '../../src/mail-import/return-to-mailbox.service';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FakeGmail, type FakeMailbox, type FakeMessage } from '../support/fake-gmail';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-55, DSN-1/RZ-76: phần chép của alias trở lại hộp thư thật (tài khoản cũ còn: chép vào conversion.renamed_address).
// Postgres thật, Gmail giả qua HTTP thật, cổng mạo danh thật; Directory users.get là stub (còn hay đã xóa).
const RENAMED = testAddress('lan.old-20261106');

const gmail = new FakeGmail();
let database: TestDatabase;
let pool: Pool;
let hubAddress: string;
let hubId: string;
let lanId: string;
let lanAddress: string;
let bId: string;
let hubBox: FakeMailbox;
let oldBox: FakeMailbox;
let hubAddresses: string[] = [];
let directoryHas = true;

const gate = new ImpersonationGate({
  logger: pino({ level: 'silent' }),
  hubAddresses: () => hubAddresses,
  directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin,
  probeMailboxes: [],
  linkedMailboxes: [],
});
const tokenProvider = { getToken: async (request: { subject: string }) => `token-${request.subject}` } as unknown as TokenProvider;
const auth = new GoogleAuthService(gate, tokenProvider);
let client: GmailMailClient;
const directory = {
  getUser: async (_flow: string, key: string) => {
    if (!directoryHas) throw new GoogleNotFoundError({ status: 404, reason: 'notFound' });
    return { id: 'u1', primaryEmail: key } as never;
  },
};

let sequence = 0;
const raw = (to: string, n = ++sequence) =>
  `From: khach${n}@example.invalid\r\nTo: ${to}\r\nDate: ${new Date(Date.UTC(2026, 10, 1) + n * 60_000).toUTCString()}\r\nMessage-ID: <m${n}@example.invalid>\r\nSubject: Thu ${n}\r\n\r\nNoi dung ${n}\r\n`;

// Thư trên hub kèm trạng thái của alias trong app.
const own = async (
  aliasId: string,
  view: 'active' | 'spam' | 'trash' | 'imported' | 'purged',
  options: { read?: boolean; sent?: boolean; hubLabels?: string[]; to?: string } = {},
): Promise<FakeMessage> => {
  const message = hubBox.add(raw(options.to ?? lanAddress), options.hubLabels ?? ['INBOX']);
  await pool.query(
    'INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, view_before_trash, entered_view_at) VALUES ($1, $2, $3, $4, $5, $6, now())',
    [aliasId, message.id, options.read ?? false, options.sent ?? false, view, view === 'trash' ? 'active' : null],
  );
  return message;
};

const messageIdOf = (message: FakeMessage) => /Message-ID: (<[^>]+>)/.exec(message.raw)![1]!;
const inOld = (message: FakeMessage) => oldBox.messages().filter((m) => m.raw.includes(messageIdOf(message)));

const service = () => new ReturnToMailboxService(pool, client, directory, gate, new AddressLock(pool), { sleep: async () => {} });

describe('alias trở lại hộp thư thật, phần chép (PLAN-4/TK-55)', () => {
  beforeAll(async () => {
    await gmail.start();
    client = new GmailMailClient(auth, { baseUrl: gmail.baseUrl });
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    await runMigrations(pool);
  }, 240_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    await gmail.stop();
  });
  beforeEach(async () => {
    gmail.reset();
    sequence = 0;
    directoryHas = true;
    await pool.query('DELETE FROM conversion');
    await pool.query('DELETE FROM admin_job');
    await pool.query('DELETE FROM message_ownership');
    await pool.query('DELETE FROM alias_message_state');
    await pool.query('DELETE FROM import_run');
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool);
    hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    hubAddresses = [hubAddress];
    const lan = (await seedAccount(pool, { role: 'alias', hubId })).account;
    lanId = lan.id;
    lanAddress = lan.address;
    bId = (await seedAccount(pool, { role: 'alias', hubId })).account.id;
    const job = await pool.query<{ id: string }>("INSERT INTO admin_job (kind, status) VALUES ('convert', 'done') RETURNING id");
    await pool.query('INSERT INTO conversion (job_id, employee_address, renamed_address, account_id) VALUES ($1, $2, $3, $4)', [
      job.rows[0]!.id,
      lanAddress,
      RENAMED,
      lanId,
    ]);
    hubBox = gmail.addMailbox(hubAddress, { token: `token-${hubAddress}` });
    oldBox = gmail.addMailbox(RENAMED, { token: `token-${RENAMED}` });
  });

  it('SPEC-3/AC-127 hộp thư thật nhận 8 thư mới theo trạng thái của lan@ (sao, Spam, Trash, nhãn "Imported"), thư trùng Message-ID bị bỏ', async () => {
    const inbox1 = await own(lanId, 'active', { read: true });
    const inbox2 = await own(lanId, 'active');
    const sent = [await own(lanId, 'active', { read: true, sent: true, hubLabels: ['SENT'] }), await own(lanId, 'active', { read: true, sent: true, hubLabels: ['SENT'] }), await own(lanId, 'active', { read: true, sent: true, hubLabels: ['SENT'] })];
    const imported = await own(lanId, 'imported', { hubLabels: [] });
    const spam = await own(lanId, 'spam', { hubLabels: ['SPAM'] });
    const trash = await own(lanId, 'trash', { read: true, hubLabels: ['INBOX'] });
    const starred = await own(lanId, 'active', { hubLabels: ['INBOX', 'STARRED'] });
    oldBox.add(inbox2.raw, ['INBOX', 'UNREAD']);

    await service().start(lanId);

    expect(oldBox.messages()).toHaveLength(9);
    expect(inOld(inbox2)).toHaveLength(1);
    const one = (m: FakeMessage) => {
      const found = inOld(m);
      expect(found).toHaveLength(1);
      return found[0]!.labelIds;
    };
    expect(one(inbox1)).toEqual(['INBOX']);
    for (const m of sent) expect(one(m)).toContain('SENT');
    expect(one(starred)).toEqual(expect.arrayContaining(['INBOX', 'STARRED', 'UNREAD']));
    expect(one(spam)).toContain('SPAM');
    expect(one(trash)).toContain('TRASH');
    const label = gmail.mailbox(RENAMED).labels().find((l) => l.name === 'Imported');
    expect(label).toBeDefined();
    expect(one(imported)).toContain(label!.id);
    expect(oldBox.messages().filter((m) => m.labelIds.includes('STARRED'))).toHaveLength(1);
  });

  it('SPEC-3/AC-135 m1 (lan@ đã đọc và xóa, B chưa xóa) ở Trash của hộp thư thật, không ở Inbox, đã đọc; vẫn ở Inbox của B', async () => {
    const m1 = await own(lanId, 'trash', { read: true, hubLabels: ['INBOX', 'UNREAD'] });
    await pool.query("INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, $2, false, false, 'active', now())", [bId, m1.id]);

    await service().start(lanId);

    const labels = inOld(m1)[0]!.labelIds;
    expect(labels).toContain('TRASH');
    expect(labels).not.toContain('INBOX');
    expect(labels).not.toContain('UNREAD');
    expect(hubBox.message(m1.id)!.labelIds).toContain('INBOX');
    expect((await pool.query("SELECT view FROM alias_message_state WHERE alias_id = $1", [bId])).rows).toEqual([{ view: 'active' }]);
  });

  it('SPEC-3/AC-139 m1 (đã chép khi chuyển, sao ở hub) có sao ở lan.old@; m2 tới sau được chép không sao', async () => {
    const m1 = await own(lanId, 'active', { read: true, hubLabels: ['INBOX', 'STARRED'] });
    oldBox.add(m1.raw, ['INBOX']);
    const m2 = await own(lanId, 'active');

    await service().start(lanId);

    expect(inOld(m1)).toHaveLength(1);
    expect(inOld(m1)[0]!.labelIds).toContain('STARRED');
    expect(inOld(m2)).toHaveLength(1);
    expect(inOld(m2)[0]!.labelIds).not.toContain('STARRED');
  });

  it('SPEC-3/AC-140 m1 không chép bản thứ hai; bản gốc ở lan.old@ thành đã đọc và ở Trash', async () => {
    const m1 = await own(lanId, 'trash', { read: true });
    oldBox.add(m1.raw, ['INBOX', 'UNREAD']);

    await service().start(lanId);

    expect(inOld(m1)).toHaveLength(1);
    expect(inOld(m1)[0]!.labelIds).toContain('TRASH');
    expect(inOld(m1)[0]!.labelIds).not.toContain('UNREAD');
    expect(inOld(m1)[0]!.labelIds).not.toContain('INBOX');
  });

  it('SPEC-3/AC-143 m2 đã purged không được chép; bản gốc m2 ở lan.old@ nằm ở Trash', async () => {
    const m2 = await own(lanId, 'purged');
    oldBox.add(m2.raw, ['INBOX', 'UNREAD']);
    const run = await pool.query<{ id: string }>("INSERT INTO import_run (kind, source, target_alias_id, dry_run, status) VALUES ('import', $1, $2, false, 'done') RETURNING id", [lanAddress, lanId]);
    await pool.query('INSERT INTO import_run_item (run_id, message_id) VALUES ($1, $2)', [run.rows[0]!.id, messageIdOf(m2)]);

    await service().start(lanId);

    expect(inOld(m2)).toHaveLength(1);
    expect(inOld(m2)[0]!.labelIds).toContain('TRASH');
    expect(oldBox.messages()).toHaveLength(1);
  });

  it('SPEC-3/AC-81 phần chép: 10 thư mới, 0 thư của alias cùng hub, 0 bản trùng', async () => {
    for (let i = 0; i < 5; i += 1) oldBox.add((await own(lanId, 'active', { read: true })).raw, ['INBOX']);
    const mine: FakeMessage[] = [];
    for (let i = 0; i < 10; i += 1) mine.push(await own(lanId, 'active'));
    const others: FakeMessage[] = [];
    for (let i = 0; i < 3; i += 1) others.push(await own(bId, 'active', { to: testAddress('b') }));

    await service().start(lanId);

    expect(oldBox.messages()).toHaveLength(15);
    for (const m of mine) expect(inOld(m)).toHaveLength(1);
    for (const m of others) expect(inOld(m)).toHaveLength(0);
    // Cổng mạo danh: tài khoản cũ chỉ được mạo danh trong lượt chạy.
    await expect(gate.assertAllowed('conversion', RENAMED)).rejects.toThrow();
  });
});
