import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GmailApiError, GmailMailClient } from '../../src/google/gmail-mail.client';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import type { TokenProvider } from '../../src/google/token-provider';
import { withBackoff } from '../../src/mail-import/backoff';
import { ImportCopyService } from '../../src/mail-import/import-copy.service';
import { ImportRunRepository } from '../../src/mail-import/import-run.repository';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-52, DSN-1/RZ-71: chạy lại không trùng, lỗi từng thư, lùi khi 429. Postgres thật, Gmail giả qua HTTP thật.
const EM = testAddress('lan');
const BASE_TIME = Date.UTC(2025, 0, 10, 8, 0, 0);

const gmail = new FakeGmail();
let database: TestDatabase;
let pool: Pool;
let hubAddress: string;
let hubId: string;
let aId: string;
let bId: string;
let emBox: FakeMailbox;
let hubBox: FakeMailbox;
let hubAddresses: string[] = [];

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

let sequence = 0;
const rawOf = (messageId: string | null, subject: string, date: number, to = EM): string =>
  `From: khach@example.invalid\r\nTo: ${to}\r\nDate: ${new Date(date).toUTCString()}\r\n${messageId === null ? '' : `Message-ID: ${messageId}\r\n`}Subject: ${subject}\r\n\r\nNoi dung\r\n`;
const add = (labels: string[], options: { messageId?: string | null; subject?: string } = {}): void => {
  sequence += 1;
  const date = BASE_TIME + sequence * 60_000;
  const messageId = options.messageId === undefined ? `<src-${sequence}@example.invalid>` : options.messageId;
  emBox.add(rawOf(messageId, options.subject ?? `Thu ${sequence}`, date), labels, { internalDate: date });
};

type Mail = ConstructorParameters<typeof ImportCopyService>[2];
// Bọc client thật: thư có tiêu đề HONG bị Gmail từ chối (thư hỏng); `stopAt` giả tiến trình bị ngắt trước lần import thứ n.
const wrap = (options: { stopAt?: number } = {}): Mail & { imports: number } => {
  const wrapper = {
    imports: 0,
    listMessages: client.listMessages.bind(client),
    batchGetMetadata: client.batchGetMetadata.bind(client),
    getMessageMetadata: client.getMessageMetadata.bind(client),
    importMessage: async (...args: Parameters<Mail['importMessage']>) => {
      wrapper.imports += 1;
      if (wrapper.imports === options.stopAt) throw new Error('tiến trình bị ngắt');
      if (Buffer.from(args[1] as Uint8Array).toString().includes('Subject: HONG')) throw new GmailApiError(400, 'invalidArgument');
      return client.importMessage(...args);
    },
  };
  return wrapper;
};
const sleeps: number[] = [];
const runs = () => new ImportRunRepository(pool);
const copy = (mail: Mail) => new ImportCopyService(pool, runs(), mail, gate, auth, { gmailBaseUrl: gmail.baseUrl, sleep: async (ms) => void sleeps.push(ms) });

const states = async (aliasId: string) =>
  (await pool.query<{ gmail_message_id: string }>('SELECT gmail_message_id FROM alias_message_state WHERE alias_id = $1', [aliasId])).rows;
const messageIdsInHub = () => hubBox.messages().map((m) => /Message-ID: (\S+)/.exec(m.raw.toString())?.[1] ?? null);

describe('chạy lại không trùng, lỗi từng thư, lùi khi 429 (PLAN-4/TK-52)', () => {
  beforeAll(async () => {
    await gmail.start();
    client = new GmailMailClient(auth, { baseUrl: gmail.baseUrl });
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    const dir = mkdtempSync(join(tmpdir(), 'import-idem-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^000[1-7]_/.test(name))) writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
    await runMigrations(pool, { dir });
  }, 240_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    await gmail.stop();
  });
  beforeEach(async () => {
    gmail.reset();
    sequence = 0;
    sleeps.length = 0;
    await pool.query('DELETE FROM message_ownership');
    await pool.query('DELETE FROM alias_message_state');
    await pool.query('DELETE FROM import_run');
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool);
    hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    hubAddresses = [hubAddress];
    aId = (await seedAccount(pool, { role: 'alias', hubId })).account.id;
    bId = (await seedAccount(pool, { role: 'alias', hubId })).account.id;
    emBox = gmail.addMailbox(EM, { token: `token-${EM}` });
    hubBox = gmail.addMailbox(hubAddress, { token: `token-${hubAddress}` });
  });

  it('SPEC-3/AC-55 ngắt ở thư 50, một thư hỏng: chạy lại 0 bản trùng, thư hỏng báo lỗi, phần còn lại được chép, số đếm theo thư mục khớp', async () => {
    for (let i = 0; i < 60; i += 1) add(['INBOX']);
    for (let i = 0; i < 15; i += 1) add(['SENT']);
    for (let i = 0; i < 10; i += 1) add(['SPAM']);
    add(['TRASH'], { subject: 'HONG' });
    for (let i = 0; i < 9; i += 1) add(['TRASH']);
    for (let i = 0; i < 5; i += 1) add(['INBOX', 'UNREAD']);
    for (let i = 0; i < 3; i += 1) add(['DRAFT']);

    await expect(copy(wrap({ stopAt: 50 })).start({ source_mailbox: EM, target_alias_id: aId })).rejects.toThrow('tiến trình bị ngắt');
    // 49 thư trước điểm ngắt; thư hỏng nằm trong số đó (Gmail liệt kê mới trước), nên 48 thư đã chép.
    expect(hubBox.messages()).toHaveLength(48);

    // Google giới hạn tần suất giữa chừng lần chạy lại: lùi rồi tiếp.
    gmail.failNext('messages.import', { status: 429, reason: 'rateLimitExceeded' }, { status: 429, reason: 'rateLimitExceeded' });
    const runId = await copy(wrap()).start({ source_mailbox: EM, target_alias_id: aId });

    const ids = messageIdsInHub();
    expect(ids).toHaveLength(99);
    expect(new Set(ids).size).toBe(99);
    expect(sleeps.length).toBe(2);
    expect(sleeps[1]).toBeGreaterThan(sleeps[0]!);

    const run = await runs().find(runId);
    expect(run).toMatchObject({ status: 'done', errors: 1, skipped: 48, drafts: 3 });
    const errors = await pool.query<{ error_code: string }>('SELECT error_code FROM import_run_error WHERE run_id = $1', [runId]);
    expect(errors.rows.map((row) => row.error_code)).toEqual(['invalidArgument']);
    // Số đếm Inbox, Sent, Spam, Trash, Drafts của nguồn = tổng đã chép (cả hai lượt) + số báo bỏ qua (lỗi).
    expect(run!.source_counts).toMatchObject({ inbox: 65, sent: 15, spam: 10, trash: 10 });
    expect(run!.drafts).toBe(3);
    const sourceTotal = Object.values(run!.source_counts).reduce((a, b) => a + b, 0);
    const copiedThisRun = Object.values(run!.view_counts).reduce((a, b) => a + b, 0);
    expect(sourceTotal).toBe(copiedThisRun + run!.skipped + run!.errors);
    expect(sourceTotal + run!.drafts).toBe(emBox.messages().length);
    expect(await states(aId)).toHaveLength(99);
  });

  it('SPEC-3/AC-116 thư <m1> của B không chặn A; 2 thư không Message-ID chép một lần và ImportRun ghi chúng; chạy lại chép 0 thư', async () => {
    const m1 = '<m1@example.invalid>';
    const existing = hubBox.add(rawOf(m1, 'Cua B', BASE_TIME), ['INBOX']);
    await pool.query("INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, $2, false, false, 'active', now())", [
      bId,
      existing.id,
    ]);
    add(['INBOX'], { messageId: m1 });
    add(['INBOX'], { messageId: null });
    add(['INBOX'], { messageId: null });

    const first = wrap();
    const runId = await copy(first).start({ source_mailbox: EM, target_alias_id: aId });
    expect(first.imports).toBe(3);
    expect(messageIdsInHub().filter((id) => id === m1)).toHaveLength(2);
    expect(await states(aId)).toHaveLength(3);
    const sourceIds = emBox.messages().filter((m) => !m.raw.toString().includes('Message-ID')).map((m) => m.id);
    const items = await pool.query<{ message_id: string }>('SELECT message_id FROM import_run_item WHERE run_id = $1', [runId]);
    expect(items.rows.map((row) => row.message_id)).toEqual(expect.arrayContaining([m1, ...sourceIds]));

    const again = wrap();
    const rerun = await copy(again).start({ source_mailbox: EM, target_alias_id: aId });
    expect(again.imports).toBe(0);
    expect(hubBox.messages()).toHaveLength(4);
    expect(await runs().find(rerun)).toMatchObject({ skipped: 3, view_counts: { inbox: 0, sent: 0, imported: 0 } });
  });

  it('DSN-1/RZ-71 429 hoặc rateLimitExceeded lùi theo cấp số nhân; lỗi khác không thử lại', async () => {
    const waits: number[] = [];
    let calls = 0;
    const result = await withBackoff(
      async () => {
        calls += 1;
        if (calls === 1) throw new GmailApiError(429, 'rateLimitExceeded');
        if (calls <= 3) throw new GmailApiError(403, 'rateLimitExceeded');
        return 'ok';
      },
      { sleep: async (ms) => void waits.push(ms) },
    );
    expect(result).toBe('ok');
    expect(waits).toEqual([1000, 2000, 4000]);
    await expect(withBackoff(async () => Promise.reject(new GmailApiError(400, 'invalidArgument')), { sleep: async (ms) => void waits.push(ms) })).rejects.toThrow();
    expect(waits).toHaveLength(3);
  });
});