import 'reflect-metadata';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

// PLAN-4/TK-71, SPEC-3/R-35, R-36, DSN-1/RZ-103, RZ-104: gửi thư có chữ ký (gọi thẳng SendService như reply-send.test.ts).
const PASSWORD = 'Aa1!aaaa';
const png = (size: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(size - 8, 7)]);
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const x = testAddress('x');

// Gỡ mọi lớp base64 để tìm chữ trong thư thô.
const decodedParts = (raw: string): string => {
  const chunks = raw.split(/\r?\n\r?\n/).slice(1);
  return chunks.map((chunk) => Buffer.from(chunk.split(/\r?\n--/)[0]!.replace(/\s/g, ''), 'base64').toString('utf8')).join('\n');
};

describe('Gửi thư có chữ ký (PLAN-4/TK-71)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let processor: HistoryProcessor;
  let a: { id: string; address: string };
  let tempDir: string;
  let n = 0;

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'send-sig-'));
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql', '0052_alias_signature.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    (harness.app.get(SendService) as unknown as { client: GmailMailClient }).client = client;
    processor = new HistoryProcessor(pool, client, new MailIndexRepository(), new StateWriter());
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tempDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    fake.reset();
    await pool.query('TRUNCATE alias_signature');
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`a-${(n += 1)}-${Date.now()}`), password: PASSWORD });
    a = { id: account.id, address: account.address };
    hub.mailbox.setSendAs([{ sendAsEmail: a.address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' }]);
  });

  const saveSignature = async (html: string, logo?: Buffer): Promise<void> => {
    await pool.query('INSERT INTO alias_signature (account_id, html, auto_insert, logo, logo_type, logo_sha256) VALUES ($1, $2, true, $3, $4, $5)', [
      a.id,
      html,
      logo ?? null,
      logo ? 'image/png' : null,
      logo ? sha(logo) : null,
    ]);
  };
  const send = (extra: Record<string, unknown>, key = randomUUID()) =>
    harness.app.get(SendService).send({ accountId: a.id, role: 'alias' }, { idempotencyKey: key, to: [x], subject: 'Chao', bodyText: 'Noi dung', ...extra } as never);

  it('SPEC-3/AC-150 có chữ ký: phần HTML có "Lan Nguyễn" in đậm và phần văn bản thuần chứa chữ ký', async () => {
    await saveSignature('<p><b>Lan Nguyễn</b> – 0901 234 567 – InApps</p>');
    await send({ signature: true });
    const raw = hub.mailbox.sent[0]!.raw;
    expect(raw).toMatch(/multipart\/alternative/);
    const text = decodedParts(raw);
    expect(text).toContain('Lan Nguyễn – 0901 234 567 – InApps');
    expect(text).toContain('<b>Lan Nguyễn</b>');
  });

  it('SPEC-3/AC-155 chữ ký có logo: thư gửi đi có phần inline Content-ID và thẻ img trỏ cid:, không địa chỉ ảnh ngoài', async () => {
    const logo = png(2000);
    await saveSignature(`<p><span style="color:#ff0000">Đỏ</span> <img src="/api/mail/signature/logo/${sha(logo)}" alt="logo"></p>`, logo);
    await send({ signature: true });
    const raw = hub.mailbox.sent[0]!.raw;
    expect(raw).toContain('multipart/related');
    expect(raw).toContain(`Content-ID: <logo-${sha(logo)}@mail-alias>`);
    expect(raw).toMatch(/Content-Disposition: inline/);
    const text = decodedParts(raw);
    expect(text).toContain(`src="cid:logo-${sha(logo)}@mail-alias"`);
    expect(text).not.toContain('/api/mail/signature/logo');
    expect(text).toContain('color:#ff0000');
  });

  it('SPEC-3/AC-156 trả lời: thân và phần trích hiện nguyên văn, chữ ký ở giữa', async () => {
    await saveSignature('<p>Lan</p>');
    deliverMail(hub.mailbox, { id: 'm1', threadId: 'th1', internalDate: 1_700_000_000_000, from: x, to: [a.address], subject: 'Plan', messageId: '<m1@example.invalid>' });
    await processor.indexMessages({ id: hub.hubId, address: hub.address }, ['m1']);
    await send({ signature: true, bodyText: '<b>Giá</b>', quotedText: 'Thư gốc <b>x</b>', reply: { messageId: 'm1' } });
    const text = decodedParts(hub.mailbox.sent[0]!.raw);
    expect(text).toContain('&lt;b&gt;Giá&lt;/b&gt;');
    expect(text).toContain('Thư gốc &lt;b&gt;x&lt;/b&gt;');
    const html = text.slice(text.indexOf('&lt;b&gt;Giá'));
    expect(html.indexOf('Lan')).toBeGreaterThan(html.indexOf('Giá'));
    expect(html.indexOf('Lan')).toBeLessThan(html.indexOf('Thư gốc'));
  });

  it('SPEC-3/AC-157 signature false hay thiếu: chỉ text/plain, không phần HTML, không phần inline', async () => {
    const logo = png(2000);
    await saveSignature(`<p>Lan <img src="/api/mail/signature/logo/${sha(logo)}" alt="l"></p>`, logo);
    await send({ signature: false });
    await send({});
    for (const message of hub.mailbox.sent) {
      expect(message.raw).toMatch(/^Content-Type: text\/plain/m);
      expect(message.raw).not.toContain('multipart');
      expect(message.raw).not.toContain('text/html');
      expect(decodedParts(message.raw)).not.toContain('Lan');
    }
  });

  it('SPEC-3/AC-161 phần văn bản thuần có "InApps (https://inapps.net)" và "InApps logo"', async () => {
    const logo = png(2000);
    await saveSignature(`<p><a href="https://inapps.net">InApps</a> <img src="/api/mail/signature/logo/${sha(logo)}" alt="InApps logo"></p>`, logo);
    await send({ signature: true });
    const text = decodedParts(hub.mailbox.sent[0]!.raw);
    expect(text).toContain('InApps (https://inapps.net)');
    expect(text).toContain('InApps logo');
  });

  it('SPEC-3/AC-162 đính kèm 26 214 400 byte cộng logo 10 KB thì 413 và không gửi gì', async () => {
    const logo = png(10_240);
    await saveSignature(`<p><img src="/api/mail/signature/logo/${sha(logo)}" alt="l"></p>`, logo);
    const id = randomUUID();
    const path = join(tempDir, id);
    writeFileSync(path, Buffer.alloc(26_214_400, 1));
    await pool.query('INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path, bytes_received) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, a.id, 'd162', 'lon.bin', 26_214_400, 'application/octet-stream', path, 26_214_400]);
    await expect(send({ signature: true, uploadIds: [id] })).rejects.toMatchObject({ status: 413 });
    expect(hub.mailbox.sent).toHaveLength(0);
  });
});
