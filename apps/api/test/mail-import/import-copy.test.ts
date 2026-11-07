import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import type { TokenProvider } from '../../src/google/token-provider';
import { MailOwnershipLookup } from '../../src/mail/mail-ownership.lookup';
import { PurgeJob } from '../../src/mail/purge.job';
import { ImportCopyService } from '../../src/mail-import/import-copy.service';
import { ImportDryRunService } from '../../src/mail-import/import-dry-run.service';
import { ImportRunRepository } from '../../src/mail-import/import-run.repository';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-51, DSN-1/RZ-70: chép thật hộp thư nhân viên vào hub của alias đích. Postgres thật (0001..0007), Gmail giả qua HTTP thật,
// cổng mạo danh thật (hộp thư nhân viên chỉ trong luồng conversion của lượt chạy).
const EM = testAddress('lan');
const OLD = testAddress('lan.old');
const DAY = 24 * 60 * 60 * 1000;
const BASE_TIME = Date.UTC(2025, 0, 10, 8, 0, 0);

const gmail = new FakeGmail();
let database: TestDatabase;
let pool: Pool;
let hubAddress: string;
let hubId: string;
let lanId: string;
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
// Thư nguồn có header Date trùng internalDate (ngày gốc).
const add = (labels: string[], to = EM): void => {
  sequence += 1;
  const date = BASE_TIME + sequence * 60_000;
  emBox.add(
    `From: khach${sequence}@example.invalid\r\nTo: ${to}\r\nDate: ${new Date(date).toUTCString()}\r\nMessage-ID: <src-${sequence}@example.invalid>\r\nSubject: Thu ${sequence}\r\n\r\nNoi dung ${sequence}\r\n`,
    labels,
    { internalDate: date },
  );
};

const runs = () => new ImportRunRepository(pool);
const copy = () => new ImportCopyService(pool, runs(), client, gate, auth, { gmailBaseUrl: gmail.baseUrl });
const dryRun = () => new ImportDryRunService(pool, runs(), client, gate);

const states = async (aliasId: string) =>
  (
    await pool.query<{ gmail_message_id: string; read: boolean; sent_by_alias: boolean; view: string; entered_view_at: Date }>(
      'SELECT gmail_message_id, read, sent_by_alias, view, entered_view_at FROM alias_message_state WHERE alias_id = $1',
      [aliasId],
    )
  ).rows;

describe('chép thật hộp thư nhân viên (PLAN-4/TK-51)', () => {
  beforeAll(async () => {
    await gmail.start();
    client = new GmailMailClient(auth, { baseUrl: gmail.baseUrl });
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    const dir = mkdtempSync(join(tmpdir(), 'import-copy-'));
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
    await pool.query('DELETE FROM message_ownership');
    await pool.query('DELETE FROM alias_message_state');
    await pool.query('DELETE FROM import_run');
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool);
    hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    hubAddresses = [hubAddress];
    lanId = (await seedAccount(pool, { role: 'alias', hubId })).account.id;
    bId = (await seedAccount(pool, { role: 'alias', hubId })).account.id;
    emBox = gmail.addMailbox(EM, { token: `token-${EM}` });
    hubBox = gmail.addMailbox(hubAddress, { token: `token-${hubAddress}` });
  });

  it('SPEC-3/AC-54 100 thư (3 sao, 5 spam cũ hơn 30 ngày): chạy thử không đổi gì; chạy thật giữ ngày gốc, đọc, đúng 3 sao; 5 spam ở Imported còn đó sau 31 ngày', async () => {
    for (let i = 0; i < 3; i += 1) add(['INBOX', 'STARRED']);
    for (let i = 0; i < 40; i += 1) add(['INBOX', 'UNREAD']);
    for (let i = 0; i < 52; i += 1) add(['INBOX']);
    for (let i = 0; i < 5; i += 1) add(['SPAM', 'UNREAD']);
    const source = emBox.messages().map((m) => ({ ...m, labelIds: [...m.labelIds] }));

    await dryRun().start({ source_mailbox: EM, target_alias_id: lanId, dry_run: true });
    expect(hubBox.messages()).toHaveLength(0);
    expect(emBox.messages().map((m) => m.labelIds)).toEqual(source.map((m) => m.labelIds));
    expect(await states(lanId)).toHaveLength(0);

    const now = new Date();
    await copy().start({ source_mailbox: EM, target_alias_id: lanId });

    const copied = hubBox.messages();
    expect(copied).toHaveLength(100);
    const bySubjectDate = new Map(copied.map((m) => [m.internalDate, m]));
    for (const original of source) {
      const target = bySubjectDate.get(original.internalDate);
      expect(target, 'ngày gốc').toBeDefined();
      expect(target!.labelIds.includes('UNREAD')).toBe(original.labelIds.includes('UNREAD'));
      expect(target!.labelIds).not.toContain('SPAM');
    }
    expect(copied.filter((m) => m.labelIds.includes('STARRED'))).toHaveLength(3);

    const rows = await states(lanId);
    expect(rows).toHaveLength(100);
    expect(rows.filter((row) => row.view === 'imported')).toHaveLength(5);
    expect(rows.filter((row) => row.view === 'spam')).toHaveLength(0);
    expect(rows.filter((row) => !row.read)).toHaveLength(45);

    await new PurgeJob(pool).purge(new Date(now.getTime() + 31 * DAY));
    expect((await states(lanId)).filter((row) => row.view === 'imported')).toHaveLength(5);
  });

  it('SPEC-3/AC-114 4 thư nhận qua lan.old@: lan@ thấy cả 4, alias B cùng hub không thấy thư nào', async () => {
    for (let i = 0; i < 4; i += 1) add(['INBOX', 'UNREAD'], OLD);

    const runId = await copy().start({ source_mailbox: EM, target_alias_id: lanId });

    const lookup = new MailOwnershipLookup(pool);
    const ids = hubBox.messages().map((m) => m.id);
    expect(ids).toHaveLength(4);
    for (const id of ids) {
      expect(await lookup.owns('mail.message', lanId, id)).toBe(true);
      expect(await lookup.owns('mail.message', bId, id)).toBe(false);
    }
    expect((await states(lanId)).filter((row) => row.view === 'active' && !row.sent_by_alias)).toHaveLength(4);
    expect(await states(bId)).toHaveLength(0);
    const ownership = await pool.query('SELECT alias_id, source, import_run_id FROM message_ownership');
    expect(ownership.rows).toHaveLength(4);
    expect(ownership.rows.every((row) => row.alias_id === lanId && row.source === 'import_run' && row.import_run_id === runId)).toBe(true);
  });

  it('SPEC-3/AC-115 2 draft không chép và ImportRun báo 2 draft; 4 thư lưu trữ ở Imported; 3 thư Inbox không có label "KH"', async () => {
    for (let i = 0; i < 2; i += 1) add(['DRAFT']);
    for (let i = 0; i < 4; i += 1) add([]);
    for (let i = 0; i < 3; i += 1) add(['INBOX', 'Label_KH']);
    add(['SENT']);

    const runId = await copy().start({ source_mailbox: EM, target_alias_id: lanId });

    const run = await runs().find(runId);
    expect(run).toMatchObject({ dry_run: false, status: 'done', drafts: 2, view_counts: { inbox: 3, sent: 1, imported: 4 } });
    const copied = hubBox.messages();
    expect(copied).toHaveLength(8);
    expect(copied.some((m) => m.labelIds.includes('DRAFT'))).toBe(false);
    expect(copied.some((m) => m.labelIds.includes('Label_KH'))).toBe(false);
    const rows = await states(lanId);
    expect(rows.filter((row) => row.view === 'imported')).toHaveLength(4);
    expect(rows.filter((row) => row.view === 'active' && !row.sent_by_alias)).toHaveLength(3);
    expect(rows.filter((row) => row.view === 'active' && row.sent_by_alias)).toHaveLength(1);
    expect(copied.filter((m) => m.labelIds.includes('INBOX'))).toHaveLength(3);
    expect(copied.filter((m) => m.labelIds.includes('SENT'))).toHaveLength(1);
  });

  it('SPEC-3/AC-134 s1 gắn SPAM và t1 gắn TRASH: ở Imported, không có label SPAM hay TRASH, 31 ngày sau vẫn ở Imported', async () => {
    add(['SPAM']);
    add(['TRASH']);
    const now = new Date();

    await copy().start({ source_mailbox: EM, target_alias_id: lanId });

    const copied = hubBox.messages();
    expect(copied).toHaveLength(2);
    for (const message of copied) expect(message.labelIds.filter((label) => label === 'SPAM' || label === 'TRASH')).toEqual([]);
    expect((await states(lanId)).map((row) => row.view)).toEqual(['imported', 'imported']);
    await new PurgeJob(pool).purge(new Date(now.getTime() + 31 * DAY));
    expect((await states(lanId)).map((row) => row.view)).toEqual(['imported', 'imported']);
    // Cổng mạo danh: quyền luồng conversion được gỡ khi lượt chạy kết thúc.
    await expect(gate.assertAllowed('conversion', EM)).rejects.toThrow();
  });
});
