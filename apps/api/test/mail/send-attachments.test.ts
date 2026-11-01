import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

// PLAN-4/TK-41, DSN-1/RZ-63, RZ-64: gửi kèm tệp tạm (uploadIds), từ chối khi còn tệp đang tải, xóa bản tạm sau khi gửi thành công.
const PASSWORD = 'Aa1!aaaa';
const MB = 1_048_576;

describe('POST /api/mail/send kèm tệp tạm (PLAN-4/TK-41)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let alias: { id: string; address: string; cookie: string };
  let client: GmailMailClient;
  let tempDir: string;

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

  // Chèn một bản tạm: `received` nhỏ hơn kích thước nghĩa là còn đang tải.
  const stage = async (draftId: string, name: string, content: Buffer, received = content.length): Promise<{ id: string; path: string }> => {
    const id = randomUUID();
    const path = join(tempDir, id);
    writeFileSync(path, content.subarray(0, received));
    await pool.query('INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path, bytes_received) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, alias.id, draftId, name, content.length, 'application/octet-stream', path, received]);
    return { id, path };
  };
  const send = (key: string, uploadIds: string[]) =>
    fetch(`${harness.baseUrl}/api/mail/send`, {
      method: 'POST',
      headers: { cookie: alias.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: key, to: [testAddress('x')], subject: 'Chao', bodyText: 'Noi dung', uploadIds }),
    });
  const staged = async () => (await pool.query('SELECT id FROM staged_file WHERE alias_id = $1', [alias.id])).rowCount;

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'send-att-'));
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tempDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    fake.reset();
    (harness.app.get(SendService) as unknown as { client: GmailMailClient }).client = client;
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`alias-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`), password: PASSWORD });
    alias = { id: account.id, address: account.address, cookie: await login(account.address) };
    hub.mailbox.setSendAs([sendAsEntry(alias.address)]);
  });

  it('SPEC-3/AC-41: còn một tệp đang tải thì send trả 409 và không gửi gì', async () => {
    const done = await stage('d41', 'xong.txt', Buffer.from('ZZ-DONE'));
    const loading = await stage('d41', 'dang-tai.bin', Buffer.alloc(100, 1), 40);
    const response = await send('draft-41', [done.id, loading.id]);
    expect(response.status).toBe(409);
    expect(hub.mailbox.sent).toHaveLength(0);
    expect(fake.callCount('messages.send')).toBe(0);
    // Bản tạm còn nguyên để tải tiếp.
    expect(await staged()).toBe(2);
    expect(existsSync(loading.path)).toBe(true);
  });

  it('SPEC-3/AC-78: gửi thành công thư kèm tệp 5 MB thì bản tạm không còn (dòng và byte trên đĩa)', async () => {
    const file = await stage('d78', 'lon.bin', Buffer.alloc(5 * MB, 7));
    const response = await send('draft-78', [file.id]);
    expect(response.status).toBe(200);
    expect(hub.mailbox.sent).toHaveLength(1);
    expect(hub.mailbox.sent[0]!.raw).toContain('lon.bin');
    expect(await staged()).toBe(0);
    expect(existsSync(file.path)).toBe(false);
  });

  it('SPEC-3/AC-108: 3 bản soạn cùng lúc, mỗi bản một tệp, gửi ra 3 thư mỗi thư đúng tệp của bản soạn', async () => {
    const files = await Promise.all([1, 2, 3].map((n) => stage(`d108-${n}`, `tep-${n}.txt`, Buffer.from(`ZZ-CONTENT-${n}`))));
    const responses = await Promise.all(files.map((file, index) => send(`draft-108-${index}`, [file.id])));
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(hub.mailbox.sent).toHaveLength(3);
    const flat = hub.mailbox.sent.map((message) => message.raw.replace(/\r?\n/g, ''));
    for (const [index] of files.entries()) {
      const mine = flat.filter((raw) => raw.includes(`tep-${index + 1}.txt`));
      expect(mine).toHaveLength(1);
      expect(mine[0]).toContain(Buffer.from(`ZZ-CONTENT-${index + 1}`).toString('base64'));
      for (const other of [1, 2, 3].filter((n) => n !== index + 1)) expect(mine[0]).not.toContain(`tep-${other}.txt`);
    }
    expect(await staged()).toBe(0);
  });
});
