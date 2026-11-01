import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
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
import { ComposePrefillService } from '../../src/mail/compose-prefill';
import { SendService } from '../../src/mail/send.service';
import { ThreadActionsService } from '../../src/mail/thread-actions.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 180_000 });

// PLAN-4/TK-44, SPEC-3/R-15, R-19, R-26, DSN-1/API-76, RZ-59: chuyển tiếp kèm đính kèm gốc lấy thẳng từ Gmail, bỏ được từng tệp, hạn mức 25 MB
// tính theo size trong metadata Gmail, đính kèm gốc không tính vào 50 MB tệp chưa gửi; thư Imported trả lời, chuyển tiếp được, xóa bị từ chối.
const PASSWORD = 'Aa1!aaaa';
const MB = 1_048_576;
const NOW = 1_700_000_000_000;

describe('Chuyển tiếp thư (PLAN-4/TK-44)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let processor: HistoryProcessor;
  let alias: { id: string; address: string; cookie: string };
  let tempDir: string;
  let sequence = 0;
  const x = testAddress('x');
  const recipient = testAddress('nguoi-nhan');

  const login = async (address: string): Promise<string> => {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };

  // Thư nhiều phần với các đính kèm base64, lập chỉ mục cho alias.
  const incoming = async (id: string, threadId: string, files: Array<{ name: string; bytes: Buffer }>): Promise<void> => {
    const edge = `edge-${id}`;
    const parts = files.flatMap((file) => [
      `--${edge}`,
      'Content-Type: application/octet-stream',
      `Content-Disposition: attachment; filename="${file.name}"`,
      'Content-Transfer-Encoding: base64',
      '',
      file.bytes.toString('base64'),
    ]);
    const raw = [
      `From: ${x}`,
      `To: ${alias.address}`,
      'Subject: Bao cao',
      `Message-ID: <${id}@example.invalid>`,
      `Content-Type: multipart/mixed; boundary="${edge}"`,
      '',
      `--${edge}`,
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Noi dung goc',
      ...parts,
      `--${edge}--`,
      '',
    ].join('\r\n');
    hub.mailbox.deliver({ raw, id, threadId, internalDate: NOW });
    await processor.indexMessages({ id: hub.hubId, address: hub.address }, [id]);
  };
  // partId theo tên, lấy từ API-77 như web.
  const partIds = async (id: string): Promise<Record<string, string>> => {
    const response = await fetch(`${harness.baseUrl}/api/mail/messages/${id}/compose?mode=forward`, { headers: { cookie: alias.cookie } });
    expect(response.status).toBe(200);
    const { attachments } = (await response.json()) as { attachments: Array<{ id: string; name: string }> };
    return Object.fromEntries(attachments.map((file) => [file.name, file.id]));
  };
  // Bản tạm đã tải đủ; byte thật chỉ ghi khi `real` (cần cho tệp được gửi).
  const stage = async (draftId: string, name: string, size: number, real = false): Promise<string> => {
    const id = randomUUID();
    const path = join(tempDir, id);
    if (real) writeFileSync(path, Buffer.alloc(size, 9));
    await pool.query('INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path, bytes_received) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, alias.id, draftId, name, size, 'application/octet-stream', path, size]);
    return id;
  };
  const send = (body: Record<string, unknown>) =>
    fetch(`${harness.baseUrl}/api/mail/send`, {
      method: 'POST',
      headers: { cookie: alias.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: `fwd-${Math.random()}`, to: [recipient], subject: 'Fwd: Bao cao', bodyText: 'Chuyen tiep', ...body }),
    });
  const forward = (messageId: string, ids: unknown[], extra: Record<string, unknown> = {}) => send({ reply: { messageId, mode: 'forward' }, forwardAttachmentIds: ids, ...extra });

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'forward-'));
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    const client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    for (const service of [SendService, ComposePrefillService, ThreadActionsService]) (harness.app.get(service) as unknown as { client: GmailMailClient }).client = client;
    processor = new HistoryProcessor(pool, client, new MailIndexRepository(), new StateWriter());
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tempDir, { recursive: true, force: true });
  });
  beforeEach(async () => {
    fake.reset();
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`a-${(sequence += 1)}-${Date.now()}`), password: PASSWORD });
    alias = { id: account.id, address: account.address, cookie: await login(account.address) };
    hub.mailbox.setSendAs([{ sendAsEmail: alias.address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' }]);
  });

  it('SPEC-3/AC-28: thư có 2 đính kèm 20 MB, bỏ 1, người nhận có 1 đính kèm đúng tên gốc và thư không mang threadId, In-Reply-To, References', async () => {
    await incoming('m1', 'th1', [
      { name: 'Bao cao.pdf', bytes: Buffer.alloc(10 * MB, 1) },
      { name: 'Bang ke.xlsx', bytes: Buffer.alloc(10 * MB, 2) },
    ]);
    const ids = await partIds('m1');
    const response = await forward('m1', [ids['Bang ke.xlsx']!]);
    expect(response.status).toBe(200);
    expect(hub.mailbox.sent).toHaveLength(1);
    const sent = hub.mailbox.sent[0]!;
    expect(sent.raw).toMatch(/^Subject: Fwd: Bao cao\r?$/m);
    expect(sent.raw).toContain('Bang ke.xlsx');
    expect(sent.raw).not.toContain('Bao cao.pdf');
    expect(sent.raw.replace(/\r?\n/g, '')).toContain(Buffer.alloc(300, 2).toString('base64').slice(0, 200));
    expect(sent.raw).not.toMatch(/^(In-Reply-To|References):/m);
    expect(sent.threadId).not.toBe('th1');
    expect(fake.callCount('messages.attachments.get')).toBe(1);
  });

  it('SPEC-3/AC-29: 20 MB gốc cộng 6 MB mới bị từ chối 413, không tải gốc và không gửi gì', async () => {
    await incoming('m1', 'th1', [
      { name: 'a.bin', bytes: Buffer.alloc(10 * MB, 1) },
      { name: 'b.bin', bytes: Buffer.alloc(10 * MB, 2) },
    ]);
    const ids = await partIds('m1');
    const fresh = await stage('d29', 'moi.bin', 6 * MB);
    const response = await forward('m1', [ids['a.bin']!, ids['b.bin']!], { uploadIds: [fresh] });
    expect(response.status).toBe(413);
    expect(hub.mailbox.sent).toHaveLength(0);
    expect(fake.callCount('messages.attachments.get')).toBe(0);
    expect((await pool.query('SELECT 1 FROM staged_file WHERE id = $1', [fresh])).rowCount).toBe(1);
  });

  it('SPEC-3/AC-29: tổng đúng 26 214 400 byte (20 MB gốc cộng 5 MB mới) vẫn được nhận', async () => {
    await incoming('m1', 'th1', [{ name: 'a.bin', bytes: Buffer.alloc(20 * MB, 1) }]);
    const ids = await partIds('m1');
    const fresh = await stage('d29b', 'moi.bin', 5 * MB, true);
    expect((await forward('m1', [ids['a.bin']!], { uploadIds: [fresh] })).status).toBe(200);
  });

  it('SPEC-3/AC-105: tệp chưa gửi 52 428 800 byte, 10 MB gốc cộng 5 MB mới vẫn gửi được và tệp 5 MB đến người nhận', async () => {
    await incoming('m1', 'th1', [{ name: 'goc.bin', bytes: Buffer.alloc(10 * MB, 1) }]);
    const ids = await partIds('m1');
    await stage('d-khac', 'cu.bin', 45 * MB);
    const fresh = await stage('d105', 'moi.bin', 5 * MB, true);
    const unsent = await pool.query<{ total: string }>('SELECT SUM(size) AS total FROM staged_file WHERE alias_id = $1', [alias.id]);
    expect(Number(unsent.rows[0]!.total)).toBe(52_428_800);
    const response = await forward('m1', [ids['goc.bin']!], { uploadIds: [fresh] });
    expect(response.status).toBe(200);
    const raw = hub.mailbox.sent[0]!.raw;
    expect(raw).toContain('moi.bin');
    expect(raw).toContain('goc.bin');
  });

  it('SPEC-3/AC-28: forwardAttachmentIds kèm mode khác forward hoặc không có reply trả 400; mode lạ 400; id không thuộc thư gốc 404', async () => {
    await incoming('m1', 'th1', [{ name: 'a.bin', bytes: Buffer.from('ZZ') }]);
    const ids = await partIds('m1');
    expect((await send({ reply: { messageId: 'm1', mode: 'reply' }, forwardAttachmentIds: [ids['a.bin']!] })).status).toBe(400);
    expect((await send({ reply: { messageId: 'm1', mode: 'replyAll' }, forwardAttachmentIds: [ids['a.bin']!] })).status).toBe(400);
    expect((await send({ forwardAttachmentIds: [ids['a.bin']!] })).status).toBe(400);
    expect((await send({ reply: { messageId: 'm1', mode: 'sai' } })).status).toBe(400);
    expect((await forward('m1', [5])).status).toBe(400);
    expect((await forward('m1', ['99'])).status).toBe(404);
    expect(hub.mailbox.sent).toHaveLength(0);
  });

  it('SPEC-3/AC-28: chuyển tiếp với mảng rỗng gửi không có tệp; Reply vẫn mang threadId và In-Reply-To', async () => {
    await incoming('m1', 'th1', [{ name: 'a.bin', bytes: Buffer.from('ZZ') }]);
    expect((await forward('m1', [])).status).toBe(200);
    expect(hub.mailbox.sent[0]!.raw).not.toContain('a.bin');
    expect(fake.callCount('messages.attachments.get')).toBe(0);
    expect((await send({ reply: { messageId: 'm1', mode: 'reply' } })).status).toBe(200);
    expect(hub.mailbox.sent[1]!.threadId).toBe('th1');
    expect(hub.mailbox.sent[1]!.raw).toMatch(/^In-Reply-To: <m1@example\.invalid>\r?$/m);
  });

  it('SPEC-3/AC-66: thư ở Imported trả lời, chuyển tiếp, chuyển về Inbox thành công; xóa bị từ chối và thư vẫn ở Imported', async () => {
    await incoming('m1', 't-imp', [{ name: 'a.bin', bytes: Buffer.from('ZZ') }]);
    await incoming('m2', 't-imp2', []);
    await pool.query("UPDATE alias_message_state SET view = 'imported' WHERE alias_id = $1", [alias.id]);
    const ids = await partIds('m1');
    expect((await send({ reply: { messageId: 'm1', mode: 'reply' } })).status).toBe(200);
    expect((await forward('m1', [ids['a.bin']!])).status).toBe(200);
    expect(hub.mailbox.sent[1]!.raw).toContain('a.bin');
    const post = (path: string, body?: unknown) =>
      fetch(`${harness.baseUrl}/api/mail/threads/${path}`, {
        method: 'POST',
        headers: { cookie: alias.cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const view = async (id: string) => (await pool.query<{ view: string }>('SELECT view FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2', [alias.id, id])).rows[0]!.view;
    expect((await post('t-imp2/trash', { view: 'imported' })).status).toBe(409);
    expect(await view('m2')).toBe('imported');
    expect((await post('t-imp/move-to-inbox')).status).toBe(204);
    expect(await view('m1')).toBe('active');
  });
});
