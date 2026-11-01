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
import { SendService } from '../../src/mail/send.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-37, SPEC-3/R-13, DSN-1/RZ-57: gửi trả lời đặt threadId, In-Reply-To, References từ thư gốc; thư gốc không thuộc alias thì 404 và không gửi gì.
// DTO chưa nhận `reply` (send.dto.ts ngoài Files của TK-37), nên test gọi thẳng SendService.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_700_000_000_000;
// AC-90 chưa có test: Inbox loại thư alias đã gửi (thread-list.repository.ts, ngoài Files của TK-37).

describe('Gửi trả lời vào hội thoại gốc (PLAN-4/TK-37)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let processor: HistoryProcessor;
  let a: { id: string; address: string };
  let b: { id: string; address: string };
  let sequence = 0;
  const x = testAddress('x');

  const alias = async (name: string) => {
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`${name}-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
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
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    hub = await seedMailHub(pool, fake);
    a = await alias('a');
    b = await alias('b');
    hub.mailbox.setSendAs([{ sendAsEmail: a.address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' }]);
  });

  // Thư vào hộp thư hub, lập chỉ mục cho alias chủ.
  const incoming = async (id: string, threadId: string, owner: { address: string }, extra: { subject?: string; references?: string[]; at: number }): Promise<void> => {
    deliverMail(hub.mailbox, {
      id,
      threadId,
      internalDate: extra.at,
      from: x,
      to: [owner.address],
      subject: extra.subject ?? 'Re: Plan',
      messageId: `<${id}@example.invalid>`,
      ...(extra.references ? { extraHeaders: { References: extra.references.join(' ') } } : {}),
    });
    await processor.indexMessages({ id: hub.hubId, address: hub.address }, [id]);
  };
  const reply = (replyTo: string, key: string) =>
    harness.app.get(SendService).send(
      { accountId: a.id, role: 'alias' },
      { idempotencyKey: key, to: [x], subject: 'Re: Plan', bodyText: 'Dap', reply: { messageId: replyTo } } as never,
    );

  it('SPEC-3/AC-25: References gồm thư được trả lời và 2 thư trước, trả lời nằm trong cùng hội thoại', async () => {
    await incoming('m1', 'th1', a, { at: NOW - 3000 });
    await incoming('m2', 'th1', a, { at: NOW - 2000, references: ['<m1@example.invalid>'] });
    await incoming('m3', 'th1', a, { at: NOW - 1000, references: ['<m1@example.invalid>', '<m2@example.invalid>'] });
    const { messageId } = await reply('m3', 'draft-25');
    const sent = hub.mailbox.sent[0]!;
    expect(sent.threadId).toBe('th1');
    expect(sent.raw).toMatch(/^In-Reply-To: <m3@example\.invalid>\r?$/m);
    expect(sent.raw).toMatch(/^References: <m1@example\.invalid>\s+<m2@example\.invalid>\s+<m3@example\.invalid>\r?$/m);
    expect(sent.raw).toMatch(/^Subject: Re: Plan\r?$/m);
    expect(messageId).toBe(sent.id);
  });

  it('SPEC-3/AC-10: hội thoại chỉ có thư của B thì trả 404 và không gửi gì', async () => {
    await incoming('b1', 'thb', b, { at: NOW });
    await expect(reply('b1', 'draft-10')).rejects.toMatchObject({ status: 404 });
    expect(hub.mailbox.sent).toHaveLength(0);
    expect((await pool.query('SELECT 1 FROM alias_message_state WHERE alias_id = $1', [a.id])).rowCount).toBe(0);
  });

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const post = async (cookie: string, reply: unknown) =>
    fetch(`${harness.baseUrl}/api/mail/send`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: `http-${Math.random()}`, to: [x], subject: 'Re: Plan', bodyText: 'Dap', reply }),
    });

  it('SPEC-3/AC-25: qua HTTP, body có reply.messageId được nhận (200) và thư vào đúng hội thoại', async () => {
    await incoming('m1', 'th1', a, { at: NOW });
    const response = await post(await login(a.address), { messageId: 'm1' });
    expect(response.status).toBe(200);
    expect(hub.mailbox.sent[0]!.threadId).toBe('th1');
  });

  it('SPEC-3/AC-10: qua HTTP, reply.messageId của thư alias khác trả 404 và không gửi gì', async () => {
    await incoming('b1', 'thb', b, { at: NOW });
    expect((await post(await login(a.address), { messageId: 'b1' })).status).toBe(404);
    expect(hub.mailbox.sent).toHaveLength(0);
  });

  it('SPEC-3/AC-25: qua HTTP, reply sai kiểu (messageId không phải chuỗi) trả 400', async () => {
    const cookie = await login(a.address);
    expect((await post(cookie, { messageId: 5 })).status).toBe(400);
    expect((await post(cookie, { messageId: '' })).status).toBe(400);
    expect(hub.mailbox.sent).toHaveLength(0);
  });
});
