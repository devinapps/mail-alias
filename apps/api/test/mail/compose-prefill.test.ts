import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ComposePrefillService } from '../../src/mail/compose-prefill';
import { seedMailAlias, deliverMail, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-35, DSN-1/API-77, RZ-57: điền sẵn bản soạn Reply hay Forward từ một thư của alias.
const PASSWORD = 'Aa1!aaaa';
const NOW = 1_800_000_000_000;

interface Prefill {
  to: string[];
  cc: string[];
  subject: string;
  quote: { from: string; to: string[]; cc: string[]; date: string; subject: string; contentType: string; content: string };
  attachments: Array<{ id: string; name: string }>;
}

describe('GET /api/mail/messages/{messageId}/compose (PLAN-4/TK-35)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let a: { id: string; address: string; cookie: string };
  let sequence = 0;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    (harness.app.get(ComposePrefillService) as unknown as { client: GmailMailClient }).client = client;
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('TRUNCATE alias_message_state, message_index');
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`alias-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: account.address, password: PASSWORD }),
    });
    expect(response.status).toBe(200);
    a = { id: account.id, address: account.address, cookie: (response.headers.get('set-cookie') ?? '').split(';')[0]! };
  });

  const person = (name: string): string => testAddress(name);

  // Thư của alias A trong hộp thư hub giả, kèm chỉ mục và dòng trạng thái.
  const mail = async (input: { id: string; from: string; to: string[]; cc?: string[]; subject?: string; replyTo?: string; sent?: boolean }): Promise<void> => {
    deliverMail(hub.mailbox, {
      id: input.id,
      threadId: `t-${input.id}`,
      internalDate: NOW,
      from: input.from,
      to: input.to,
      ...(input.cc ? { cc: input.cc } : {}),
      subject: input.subject ?? 'Plan',
      ...(input.replyTo ? { extraHeaders: { 'Reply-To': input.replyTo } } : {}),
    });
    await pool.query('INSERT INTO message_index (hub_id, id, thread_id, internal_date) VALUES ($1, $2, $3, $4)', [hub.hubId, input.id, `t-${input.id}`, NOW]);
    await pool.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
       VALUES ($1, $2, true, $3, 'active', to_timestamp($4 / 1000.0))`,
      [a.id, input.id, input.sent ?? false, NOW],
    );
  };
  const compose = async (id: string, mode: string): Promise<Prefill> => {
    const response = await fetch(`${harness.baseUrl}/api/mail/messages/${id}/compose?mode=${mode}`, { headers: { cookie: a.cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as Prefill;
  };

  it('SPEC-3/AC-26 Reply tới X khi thư cuối do alias gửi tới X, tới R khi thư từ E có Reply-To R, tới E khi không có Reply-To; không bao giờ tới alias', async () => {
    const [x, e, r] = [person('x'), person('e'), person('r')];
    await mail({ id: 'm1', from: a.address, to: [x], sent: true });
    await mail({ id: 'm2', from: e, to: [a.address], replyTo: r });
    await mail({ id: 'm3', from: e, to: [a.address] });
    expect((await compose('m1', 'reply')).to).toEqual([x]);
    expect((await compose('m2', 'reply')).to).toEqual([r]);
    expect((await compose('m3', 'reply')).to).toEqual([e]);
  });

  it('SPEC-3/AC-73 Reply trên thư alias gửi To X, Cc Y thì tới X và Y, không tới alias', async () => {
    const [x, y] = [person('x'), person('y')];
    await mail({ id: 'm1', from: a.address, to: [x], cc: [y], sent: true });
    const result = await compose('m1', 'reply');
    expect([...result.to, ...result.cc].sort()).toEqual([x, y].sort());
    expect([...result.to, ...result.cc]).not.toContain(a.address);
  });

  it('SPEC-3/AC-99 Reply trên thư alias gửi mà To chỉ là chính alias thì To để trống', async () => {
    await mail({ id: 'm1', from: a.address, to: [a.address.toUpperCase()], sent: true });
    expect(await compose('m1', 'reply')).toMatchObject({ to: [], cc: [] });
  });

  it('SPEC-3/AC-96 tiêu đề trả lời: "RE: Plan", "re:Plan", "Re: Aw: Plan", "Re: TL: Plan"', async () => {
    const subjects: Array<[string, string]> = [
      ['RE: Plan', 'RE: Plan'],
      ['re:Plan', 're:Plan'],
      ['Aw: Plan', 'Re: Aw: Plan'],
      ['TL: Plan', 'Re: TL: Plan'],
    ];
    for (const [index, [subject]] of subjects.entries()) await mail({ id: `m${index}`, from: person('e'), to: [a.address], subject });
    for (const [index, [, expected]] of subjects.entries()) expect((await compose(`m${index}`, 'reply')).subject).toBe(expected);
  });

  it('SPEC-3/AC-97 chuyển tiếp "Fwd: Plan" và "Plan" đều ra "Fwd: Plan", To và Cc trống', async () => {
    await mail({ id: 'm1', from: person('e'), to: [a.address], subject: 'Fwd: Plan' });
    await mail({ id: 'm2', from: person('e'), to: [a.address], subject: 'Plan' });
    for (const id of ['m1', 'm2']) expect(await compose(id, 'forward')).toMatchObject({ subject: 'Fwd: Plan', to: [], cc: [] });
  });

  it('SPEC-3/R-04 thư không thuộc alias nhận 404 và mode sai nhận 400', async () => {
    const missing = await fetch(`${harness.baseUrl}/api/mail/messages/nope/compose?mode=reply`, { headers: { cookie: a.cookie } });
    expect(missing.status).toBe(404);
    await mail({ id: 'm1', from: person('e'), to: [a.address] });
    const bad = await fetch(`${harness.baseUrl}/api/mail/messages/m1/compose?mode=other`, { headers: { cookie: a.cookie } });
    expect(bad.status).toBe(400);
  });
});
