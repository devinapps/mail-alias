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

// PLAN-4/TK-32, DSN-1/API-76, RZ-54, RZ-55: POST /api/mail/send lần đầu: DTO chặn thiếu To và địa chỉ sai, kiểm send-as trước khi gửi.
const PASSWORD = 'Aa1!aaaa';

describe('POST /api/mail/send, kiểm đầu vào (PLAN-4/TK-32)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let alias: { id: string; address: string; cookie: string };

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    (harness.app.get(SendService) as unknown as { client: GmailMailClient }).client = client;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`alias-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    alias = { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
    hub.mailbox.setSendAs([{ sendAsEmail: alias.address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' }]);
  });

  const send = (body: Record<string, unknown>, cookie = alias.cookie) =>
    fetch(`${harness.baseUrl}/api/mail/send`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: `key-${Math.random().toString(16).slice(2)}`, to: [testAddress('x')], subject: 'Chao', bodyText: 'Noi dung', ...body }),
    });
  const sentCount = () => fake.callCount('messages.send');

  it('SPEC-3/AC-20: người nhận "abc@" bị chặn 400, không gửi', async () => {
    const response = await send({ to: ['abc@'] });
    expect(response.status).toBe(400);
    expect(sentCount()).toBe(0);
    const cc = await send({ cc: ['abc@'] });
    expect(cc.status).toBe(400);
    expect(sentCount()).toBe(0);
  });

  it('SPEC-3/AC-71: chỉ có Bcc, không có To, bị chặn 400, không gửi', async () => {
    const response = await send({ to: [], bcc: [testAddress('b')] });
    expect(response.status).toBe(400);
    expect(sentCount()).toBe(0);
  });

  it('SPEC-3/AC-23: alias chưa đăng ký send-as trên hub nhận 422, 0 thư rời hub', async () => {
    hub.mailbox.setSendAs([]);
    const response = await send({});
    expect(response.status).toBe(422);
    expect(sentCount()).toBe(0);
    expect(hub.mailbox.sent).toHaveLength(0);
  });

  it('SPEC-3/AC-95: tiêu đề và nội dung rỗng vẫn gửi; 100 người nhận đều được gửi', async () => {
    const empty = await send({ subject: '', bodyText: '' });
    expect(empty.status).toBe(200);
    expect(((await empty.json()) as { messageId: string }).messageId).toEqual(expect.any(String));
    const many = Array.from({ length: 100 }, (_, i) => testAddress(`r${i}`));
    const response = await send({ to: many });
    expect(response.status).toBe(200);
    expect(hub.mailbox.sent).toHaveLength(2);
    const raw = hub.mailbox.sent[1]!.raw;
    for (const address of many) expect(raw).toContain(address);
    expect(raw).toContain(`From: Ten Hien Thi <${alias.address}>`);
  });

  it('SPEC-3/R-24: ký tự điều khiển trong tiêu đề bị từ chối 400 trước mọi bước gửi', async () => {
    const response = await send({ subject: 'a\r\nBcc: x' });
    expect(response.status).toBe(400);
    expect(fake.callCount()).toBe(0);
  });
});
