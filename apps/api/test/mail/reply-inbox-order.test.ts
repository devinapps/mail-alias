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
import { ThreadListService } from '../../src/mail/thread-list.service';
import { ThreadMetadataService } from '../../src/mail/thread-metadata.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { deliverMail, seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-37, SPEC-3/R-07: thư alias trả lời trong hội thoại đẩy hội thoại lên đầu Inbox.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_700_000_000_000;

describe('Trả lời đẩy hội thoại lên đầu Inbox (PLAN-4/TK-37)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let processor: HistoryProcessor;
  let a: { id: string; address: string };
  const x = testAddress('x');

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    (harness.app.get(SendService) as unknown as { client: GmailMailClient }).client = client;
    (harness.app.get(ThreadMetadataService) as unknown as { client?: GmailMailClient }).client = client;
    processor = new HistoryProcessor(pool, client, new MailIndexRepository(), new StateWriter());
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`a-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`), password: PASSWORD });
    a = { id: account.id, address: account.address };
    hub.mailbox.setSendAs([{ sendAsEmail: a.address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' }]);
  });

  const incoming = async (id: string, threadId: string, at: number): Promise<void> => {
    deliverMail(hub.mailbox, { id, threadId, internalDate: at, from: x, to: [a.address], subject: `Plan ${threadId}`, messageId: `<${id}@example.invalid>` });
    await processor.indexMessages({ id: hub.hubId, address: hub.address }, [id]);
  };

  it('SPEC-3/AC-90: trả lời trong H3 thì H3 ở đầu Inbox', async () => {
    await incoming('h3', 'H3', NOW - 3000);
    await incoming('h2', 'H2', NOW - 2000);
    await incoming('h1', 'H1', NOW - 1000);
    const { messageId } = await harness.app
      .get(SendService)
      .send({ accountId: a.id, role: 'alias' }, { idempotencyKey: 'draft-90', to: [x], subject: 'Re: Plan H3', bodyText: 'Dap', reply: { messageId: 'h3' } } as never);
    await processor.indexMessages({ id: hub.hubId, address: hub.address }, [messageId]);
    const page = await harness.app.get(ThreadListService).list({ accountId: a.id, role: 'alias' }, 'inbox');
    expect((page.threads as { threadId: string; messageCount: number }[]).map((row) => row.threadId)).toEqual(['H3', 'H1', 'H2']);
    expect((page.threads[0] as { messageCount: number }).messageCount).toBe(1); // số thư của danh sách Inbox chỉ đếm thư đến
  });

  it('SPEC-3/AC-90: hội thoại chỉ có thư alias đã gửi không vào Inbox', async () => {
    await incoming('h1', 'H1', NOW);
    await harness.app.get(SendService).send({ accountId: a.id, role: 'alias' }, { idempotencyKey: 'draft-new', to: [x], subject: 'Moi', bodyText: 'Noi dung' });
    const sentId = hub.mailbox.sent[0]!.id;
    await processor.indexMessages({ id: hub.hubId, address: hub.address }, [sentId]);
    const page = await harness.app.get(ThreadListService).list({ accountId: a.id, role: 'alias' }, 'inbox');
    expect((page.threads as { threadId: string }[]).map((row) => row.threadId)).toEqual(['H1']);
  });
});
