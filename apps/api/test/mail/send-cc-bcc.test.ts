import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { HistoryProcessor } from '../../src/mail-index/history-processor';
import { MailIndexRepository } from '../../src/mail-index/mail-index.repository';
import { StateWriter } from '../../src/mail-index/state-writer';
import { MailOwnershipLookup } from '../../src/mail/mail-ownership.lookup';
import { MessageOwnershipRepository } from '../../src/mail/message-ownership.repository';
import { SendService } from '../../src/mail/send.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-34, SPEC-3/R-12, DSN-1/RZ-56, DSN-1/DM-35: Cc ghi vào header, Bcc chỉ để gửi; alias cùng hub nhận được ghi message_ownership (same_hub_send).
const PASSWORD = 'Aa1!aaaa';
const escape = (text: string): string => text.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');

describe('Cc và Bcc, sở hữu của alias cùng hub (PLAN-4/TK-34)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let lookup: MailOwnershipLookup;
  let processor: HistoryProcessor;
  let a: { id: string; address: string; cookie: string };
  let b: { id: string; address: string };
  let c: { id: string; address: string };
  let d: { id: string; address: string };
  const x = testAddress('x');
  const z = testAddress('z');

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const sendAsEntry = (address: string) => ({ sendAsEmail: address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' as const });
  const alias = async (name: string) => {
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`${name}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`), password: PASSWORD });
    return { id: account.id, address: account.address };
  };

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    (harness.app.get(SendService) as unknown as { client: GmailMailClient }).client = client;
    processor = new HistoryProcessor(pool, client, new MailIndexRepository(), new StateWriter());
    lookup = new MailOwnershipLookup(pool);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    hub = await seedMailHub(pool, fake);
    const sender = await alias('a');
    a = { ...sender, cookie: await login(sender.address) };
    b = await alias('b');
    c = await alias('c');
    d = await alias('d');
    hub.mailbox.setSendAs([sendAsEntry(a.address)]);
  });

  const post = (key: string, recipients: { to: string[]; cc?: string[]; bcc?: string[] }) =>
    fetch(`${harness.baseUrl}/api/mail/send`, {
      method: 'POST',
      headers: { cookie: a.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: key, ...recipients, subject: 'Chao', bodyText: 'Noi dung' }),
    });
  const send = async (key: string, recipients: { to: string[]; cc?: string[]; bcc?: string[] }): Promise<string> => {
    const response = await post(key, recipients);
    expect(response.status).toBe(200);
    return ((await response.json()) as { messageId: string }).messageId;
  };
  const index = (id: string) => processor.indexMessages({ id: hub.hubId, address: hub.address }, [id]);
  const stateOf = async (aliasId: string, id: string) =>
    (await pool.query('SELECT read, sent_by_alias, view FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2', [aliasId, id])).rows[0];
  const owners = async (id: string): Promise<string[]> =>
    (await pool.query<{ alias_id: string; source: string }>('SELECT alias_id, source FROM message_ownership WHERE gmail_message_id = $1 AND alias_id = ANY($2::uuid[])', [id, [a.id, b.id, c.id, d.id]])).rows
      .map((row) => `${row.alias_id}:${row.source}`)
      .sort();
  const expectedOwners = (...aliases: { id: string }[]): string[] => aliases.map((owner) => `${owner.id}:same_hub_send`).sort();

  it('SPEC-3/AC-24: To X, Cc Y, Bcc Z: Cc nằm trong header, Z không ở To hay Cc và không vào chỉ mục', async () => {
    const id = await send('draft-24', { to: [x], cc: [b.address], bcc: [z] });
    const raw = hub.mailbox.sent[0]!.raw;
    expect(raw).toMatch(new RegExp(`^Cc: .*${escape(b.address)}`, 'mi'));
    expect(raw).not.toMatch(new RegExp(`^(To|Cc): .*${escape(z)}`, 'mi'));
    await index(id);
    const { rows } = await pool.query<{ to_addresses: string[]; cc_addresses: string[]; delivered_to: string[] }>(
      'SELECT to_addresses, cc_addresses, delivered_to FROM message_index WHERE id = $1 AND hub_id = $2',
      [id, hub.hubId],
    );
    expect(rows[0]!.to_addresses).toEqual([x]);
    expect(rows[0]!.cc_addresses).toEqual([b.address]);
    expect(JSON.stringify(rows[0])).not.toContain(z);
  });

  it('SPEC-3/AC-72: B nhận qua Bcc: có trong Inbox của B, chưa đọc nhờ bản ghi sở hữu; X không thấy B hay Z', async () => {
    const id = await send('draft-72', { to: [x], bcc: [b.address, z] });
    expect(await owners(id)).toEqual(expectedOwners(b));
    await index(id);
    expect(await stateOf(b.id, id)).toMatchObject({ read: false, sent_by_alias: false, view: 'active' });
    expect(await lookup.owns('mail.message', b.id, id)).toBe(true);
    const { rows } = await pool.query<{ to_addresses: string[]; cc_addresses: string[] }>('SELECT to_addresses, cc_addresses FROM message_index WHERE id = $1 AND hub_id = $2', [id, hub.hubId]);
    expect([...rows[0]!.to_addresses, ...rows[0]!.cc_addresses]).toEqual([x]);
  });

  it('SPEC-3/AC-72: bản ghi sở hữu ghi sau khi thư đã được lập chỉ mục (push tới trước COMMIT) vẫn cho B trạng thái chưa đọc', async () => {
    const id = await send('draft-72b', { to: [x], bcc: [b.address] });
    await pool.query('DELETE FROM message_ownership WHERE gmail_message_id = $1', [id]);
    await pool.query('DELETE FROM alias_message_state WHERE alias_id = $1', [b.id]);
    await index(id);
    expect(await stateOf(b.id, id)).toBeUndefined();
    const client = await pool.connect();
    try {
      await MessageOwnershipRepository.recordSameHubSend(client, hub.hubId, id, [x, b.address]);
    } finally {
      client.release();
    }
    expect(await stateOf(b.id, id)).toMatchObject({ read: false, view: 'active' });
  });

  it('SPEC-3/AC-119: To X, Cc C, Bcc B: B và C có bản ghi sở hữu và có trong Inbox, D không thấy', async () => {
    const id = await send('draft-119', { to: [x], cc: [c.address], bcc: [b.address] });
    expect(await owners(id)).toEqual(expectedOwners(b, c));
    await index(id);
    for (const owner of [b, c]) expect(await stateOf(owner.id, id)).toMatchObject({ view: 'active', read: false });
    expect(await stateOf(d.id, id)).toBeUndefined();
    expect(await lookup.owns('mail.message', d.id, id)).toBe(false);
  });

  it('SPEC-3/AC-02: thư của A tới B có trong Sent của A và Inbox của B', async () => {
    const id = await send('draft-02', { to: [b.address] });
    await index(id);
    expect(await stateOf(a.id, id)).toMatchObject({ sent_by_alias: true, read: true, view: 'active' });
    expect(await stateOf(b.id, id)).toMatchObject({ sent_by_alias: false, read: false, view: 'active' });
    expect(await owners(id)).toEqual(expectedOwners(b));
  });

  it('DSN-1/RZ-56: gửi lỗi thì không ghi bản ghi sở hữu', async () => {
    fake.failNext('messages.send', { status: 503 });
    expect((await post('draft-56', { to: [b.address] })).status).toBe(503);
    expect((await pool.query('SELECT 1 FROM message_ownership WHERE alias_id = $1', [b.id])).rowCount).toBe(0);
  });
});
