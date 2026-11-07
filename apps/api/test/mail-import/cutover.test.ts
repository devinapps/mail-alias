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
import type { CutoverPorts } from '../../src/mail-import/cutover-ports';
import { CutoverService } from '../../src/mail-import/cutover.service';
import { ImportCopyService } from '../../src/mail-import/import-copy.service';
import { ImportRunRepository } from '../../src/mail-import/import-run.repository';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-53, DSN-1/API-84: chuyển địa chỉ theo thứ tự. Postgres thật, Gmail giả qua HTTP thật; bước Google của PLAN SPEC-2 qua cổng giả.
const LAN = testAddress('lan');
const RENAMED = testAddress('lan-cu');
const BASE_TIME = Date.UTC(2025, 0, 10, 8, 0, 0);

const gmail = new FakeGmail();
let database: TestDatabase;
let pool: Pool;
let hubAddress: string;
let aliasId: string;
let lanBox: FakeMailbox;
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
const rawOf = (subject: string, date: number): string =>
  `From: khach@example.invalid\r\nTo: ${LAN}\r\nDate: ${new Date(date).toUTCString()}\r\nMessage-ID: <src-${subject}@example.invalid>\r\nSubject: ${subject}\r\n\r\nNoi dung\r\n`;
const deliverTo = (box: FakeMailbox, subject: string): void => {
  sequence += 1;
  const date = BASE_TIME + sequence * 60_000;
  box.add(rawOf(subject, date), ['INBOX'], { internalDate: date });
};

const runs = () => new ImportRunRepository(pool);
const copyService = () => new ImportCopyService(pool, runs(), client, gate, auth, { gmailBaseUrl: gmail.baseUrl, sleep: async () => undefined });

// Cổng giả: ghi thứ tự lời gọi; đổi tên chuyển hộp thư sang địa chỉ mới; địa chỉ còn trỏ về tài khoản cũ ở 2 lần hỏi đầu, trong lúc đó 1 thư tới tài khoản cũ.
const fakePorts = (options: { dnsReady?: boolean } = {}) => {
  const calls: string[] = [];
  let renamedBox: FakeMailbox | undefined;
  let polls = 0;
  const ports: CutoverPorts = {
    dnsReady: async (address) => {
      calls.push(`dns:${address}`);
      return options.dnsReady ?? true;
    },
    renameOldAccount: async (address) => {
      calls.push(`rename:${address}`);
      renamedBox = gmail.addMailbox(RENAMED, { token: `token-${RENAMED}` });
      for (const message of lanBox.messages()) renamedBox.add(message.raw, message.labelIds, { id: message.id, internalDate: message.internalDate });
      return { renamedAddress: RENAMED };
    },
    addressPointsToOldAccount: async (address) => {
      polls += 1;
      calls.push(`wait:${address}`);
      if (polls === 1) deliverTo(renamedBox!, 'trong-luc-cho');
      return polls < 3;
    },
    addAliasToHub: async (address, hub) => {
      calls.push(`add_alias:${address}:${hub}`);
    },
    sendTestMail: async (address) => {
      calls.push(`test_mail:${address}`);
      return { delivered: true };
    },
  };
  return { ports, calls };
};

const cutover = (ports: CutoverPorts) =>
  new CutoverService(pool, runs(), ports,(source, targetAliasId) => copyService().start({ source_mailbox: source, target_alias_id: targetAliasId }), {
    sleep: async () => undefined,
  });

describe('chuyển địa chỉ theo thứ tự (PLAN-4/TK-53)', () => {
  beforeAll(async () => {
    await gmail.start();
    client = new GmailMailClient(auth, { baseUrl: gmail.baseUrl });
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    const dir = mkdtempSync(join(tmpdir(), 'cutover-'));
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
    const hubId = await seedHub(pool);
    hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    hubAddresses = [hubAddress];
    aliasId = (await seedAccount(pool, { role: 'alias', hubId })).account.id;
    lanBox = gmail.addMailbox(LAN, { token: `token-${LAN}` });
    hubBox = gmail.addMailbox(hubAddress, { token: `token-${hubAddress}` });
    for (let i = 0; i < 4; i += 1) deliverTo(lanBox, `cu-${i}`);
  });

  const copied = () => copyService().start({ source_mailbox: LAN, target_alias_id: aliasId });

  it('SPEC-3/AC-83 thư thử sau chép, sau đổi tên, sau thêm alias đều tới', async () => {
    const runId = await copied();
    const { ports, calls } = fakePorts();
    const result = await cutover(ports).run(runId);

    expect(calls.filter((call) => call.startsWith('test_mail:'))).toEqual([`test_mail:${LAN}`, `test_mail:${LAN}`, `test_mail:${LAN}`]);
    const order = calls.filter((call) => !call.startsWith('wait:') && !call.startsWith('dns:'));
    expect(order).toEqual([`test_mail:${LAN}`, `rename:${LAN}`, `test_mail:${LAN}`, `add_alias:${LAN}:${hubAddress}`, `test_mail:${LAN}`]);
    const delivered = result.steps.filter((step) => step.test_mail_delivered !== undefined).map((step) => [step.step, step.test_mail_delivered]);
    expect(delivered).toEqual([
      ['copy', true],
      ['rename', true],
      ['add_alias', true],
    ]);
  });

  it('SPEC-3/AC-126 alias chỉ được thêm sau khi hết trỏ về tài khoản cũ; thư trong lúc chờ được chép bù; 0 bản trùng', async () => {
    const runId = await copied();
    expect(hubBox.messages()).toHaveLength(4);
    const { ports, calls } = fakePorts();
    const result = await cutover(ports).run(runId);

    const lastWait = calls.lastIndexOf(`wait:${LAN}`);
    const addAlias = calls.indexOf(`add_alias:${LAN}:${hubAddress}`);
    expect(calls.filter((call) => call.startsWith('wait:'))).toHaveLength(3);
    expect(addAlias).toBeGreaterThan(lastWait);
    expect(result.steps.map((step) => step.step)).toEqual(['copy', 'rename', 'wait_address', 'add_alias', 'catch_up_copy']);

    const subjects = hubBox.messages().map((m) => /Subject: (\S+)/.exec(m.raw.toString())?.[1]);
    expect(subjects).toHaveLength(5);
    expect(new Set(subjects).size).toBe(5);
    expect(subjects).toContain('trong-luc-cho');
    const states = await pool.query('SELECT 1 FROM alias_message_state WHERE alias_id = $1', [aliasId]);
    expect(states.rowCount).toBe(5);
    const run = await pool.query<{ status: string; cutover_at: Date | null }>('SELECT status, cutover_at FROM import_run WHERE id = $1', [runId]);
    expect(run.rows[0]!.status).toBe('cutover_done');
    expect(run.rows[0]!.cutover_at).not.toBeNull();
  });

  it('DSN-1/API-84 409 khi bước chép chưa xong, đếm chưa khớp, hoặc MX, SPF chưa đạt; không gọi đổi tên', async () => {
    const runId = await copied();
    const dnsFail = fakePorts({ dnsReady: false });
    await expect(cutover(dnsFail.ports).run(runId)).rejects.toMatchObject({ status: 409 });
    expect(dnsFail.calls.some((call) => call.startsWith('rename:'))).toBe(false);

    await pool.query("UPDATE import_run SET status = 'running' WHERE id = $1", [runId]);
    const notDone = fakePorts();
    await expect(cutover(notDone.ports).run(runId)).rejects.toMatchObject({ status: 409 });
    expect(notDone.calls).toEqual([]);

    await pool.query("UPDATE import_run SET status = 'done' WHERE id = $1", [runId]);
    await pool.query("INSERT INTO import_run_error (run_id, source_message_id, error_code) VALUES ($1, 'x', 'invalidArgument')", [runId]);
    const mismatch = fakePorts();
    await expect(cutover(mismatch.ports).run(runId)).rejects.toMatchObject({ status: 409 });
    expect(mismatch.calls).toEqual([]);
  });
});
