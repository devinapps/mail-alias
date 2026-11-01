import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { SendService } from '../../src/mail/send.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-33, DSN-1/RZ-54: idempotencyKey theo bản soạn, sổ mail_send_ledger, dò Message-ID trong Sent trước khi gửi lại.
const PASSWORD = 'Aa1!aaaa';
const escape = (text: string): string => text.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');

describe('POST /api/mail/send, gửi đúng một thư (PLAN-4/TK-33)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let alias: { id: string; address: string; cookie: string };
  let client: GmailMailClient;

  const setClient = (value: GmailMailClient) => {
    (harness.app.get(SendService) as unknown as { client: GmailMailClient }).client = value;
  };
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

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    setClient(client);
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`alias-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`), password: PASSWORD });
    alias = { id: account.id, address: account.address, cookie: await login(account.address) };
    hub.mailbox.setSendAs([sendAsEntry(alias.address)]);
  });

  const send = (key: string, cookie = alias.cookie) =>
    fetch(`${harness.baseUrl}/api/mail/send`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: key, to: [testAddress('x')], subject: 'Chao', bodyText: 'Noi dung' }),
    });
  const ledger = async () => (await pool.query('SELECT state, gmail_message_id, rfc822_message_id FROM mail_send_ledger WHERE alias_id = $1', [alias.id])).rows;

  it('SPEC-3/AC-21: bấm Send hai lần cùng lúc cùng idempotencyKey thì người nhận 1 thư, hai lần cùng messageId', async () => {
    const [first, second] = await Promise.all([send('draft-21'), send('draft-21')]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const a = (await first.json()) as { messageId: string };
    const b = (await second.json()) as { messageId: string };
    expect(a.messageId).toBe(b.messageId);
    expect(hub.mailbox.sent).toHaveLength(1);
    expect(fake.callCount('messages.send')).toBe(1);
    // Lần bấm thứ ba sau đó vẫn trả kết quả cũ.
    expect(((await (await send('draft-21')).json()) as { messageId: string }).messageId).toBe(a.messageId);
    expect(hub.mailbox.sent).toHaveLength(1);
    const rows = await ledger();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ state: 'sent', gmail_message_id: a.messageId });
    expect(hub.mailbox.sent[0]!.raw).toMatch(new RegExp(`^Message-ID: ${escape(rows[0].rfc822_message_id)}\\r?$`, 'mi'));
  });

  it('SPEC-3/AC-21: hai bản soạn khác key là hai thư', async () => {
    expect((await send('draft-a')).status).toBe(200);
    expect((await send('draft-b')).status).toBe(200);
    expect(hub.mailbox.sent).toHaveLength(2);
  });

  it('SPEC-3/AC-70: Google đã nhận nhưng phản hồi mất, Retry không gửi lại và trả id thư đã có trong Sent', async () => {
    const real = client.sendMessage.bind(client);
    const lost = vi.spyOn(client, 'sendMessage').mockImplementationOnce(async (...args) => {
      await real(...args);
      throw new Error('socket hang up');
    });
    const first = await send('draft-70');
    expect(first.status).toBe(503);
    expect(hub.mailbox.sent).toHaveLength(1);
    expect((await ledger())[0]).toMatchObject({ state: 'sending', gmail_message_id: null });
    const retry = await send('draft-70');
    expect(retry.status).toBe(200);
    expect(((await retry.json()) as { messageId: string }).messageId).toBe(hub.mailbox.sent[0]!.id);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(hub.mailbox.sent).toHaveLength(1);
    expect((await ledger())[0]).toMatchObject({ state: 'sent', gmail_message_id: hub.mailbox.sent[0]!.id });
    lost.mockRestore();
  });

  it('SPEC-3/AC-123: Google không nhận (503), Retry gửi lại và người nhận đúng 1 thư', async () => {
    fake.failNext('messages.send', { status: 503 });
    const first = await send('draft-123');
    expect(first.status).toBe(503);
    expect(hub.mailbox.sent).toHaveLength(0);
    const retry = await send('draft-123');
    expect(retry.status).toBe(200);
    expect(hub.mailbox.sent).toHaveLength(1);
    expect(((await retry.json()) as { messageId: string }).messageId).toBe(hub.mailbox.sent[0]!.id);
    expect(await ledger()).toHaveLength(1);
  });

  it('DSN-1/RZ-54: cùng idempotencyKey ở hai alias khác nhau là hai thư độc lập', async () => {
    expect((await send('shared')).status).toBe(200);
    const other = await seedMailAlias(pool, hub.hubId, { address: testAddress(`alias2-${Date.now()}`), password: PASSWORD });
    hub.mailbox.setSendAs([sendAsEntry(alias.address), sendAsEntry(other.account.address)]);
    const response = await send('shared', await login(other.account.address));
    expect(response.status).toBe(200);
    expect(hub.mailbox.sent).toHaveLength(2);
  });
});
