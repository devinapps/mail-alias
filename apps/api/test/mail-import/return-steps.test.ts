import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import pino from 'pino';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddressLock } from '../../src/provisioning/address-lock';
import { runMigrations } from '../../src/db/migrate';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { DirectoryClient } from '../../src/google/directory.client';
import { GoogleNotFoundError } from '../../src/google/google-errors';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import type { TokenProvider } from '../../src/google/token-provider';
import { ReturnStepsService, type NewGoogleUser } from '../../src/mail-import/return-steps.service';
import { ReturnToMailboxService } from '../../src/mail-import/return-to-mailbox.service';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { FakeGmail, type FakeMailbox, type FakeMessage } from '../support/fake-gmail';
import { FakeGoogle } from '../support/fake-google';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-56, DSN-1/RZ-76, DSN-1/API-87: thứ tự bước của alias trở lại hộp thư thật. Postgres thật, Gmail giả qua HTTP thật, cổng mạo danh thật;
// Directory là stub ghi lại thứ tự lời gọi (gỡ group, đổi tên, tạo user) và đổi hộp thư giả theo lời gọi đó.
const RENAMED = testAddress('lan.old-20261106');
const DOC = join(__dirname, '../../../../docs/ops/return-to-mailbox.md');

const gmail = new FakeGmail();
let database: TestDatabase;
let pool: Pool;
let hubAddress: string;
let hubId: string;
let lanId: string;
let lanAddress: string;
let hubBox: FakeMailbox;
let oldBox: FakeMailbox;
let hubAddresses: string[] = [];
let oldExists = true;
let groupExists = true;
let addressOwned = false;
let calls: string[] = [];
let inserted: NewGoogleUser[] = [];
let beforeRemoveGroup: () => Promise<void> = async () => {};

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
const notFound = () => new GoogleNotFoundError({ status: 404, reason: 'notFound' });

const directory = {
  getUser: async (_flow: string, key: string) => {
    calls.push(`getUser ${key}`);
    if (key === RENAMED && oldExists) return { id: 'u1', primaryEmail: RENAMED } as never;
    if (key === lanAddress && addressOwned) return { id: 'u1', primaryEmail: lanAddress } as never;
    throw notFound();
  },
  getGroup: async (_flow: string, key: string) => {
    calls.push(`getGroup ${key}`);
    if (!groupExists) throw notFound();
    return { id: 'g1', email: key } as never;
  },
  deleteGroup: async (_flow: string, key: string) => {
    await beforeRemoveGroup();
    calls.push(`deleteGroup ${key}`);
    groupExists = false;
  },
  // Đổi tên: hộp thư của tài khoản cũ nay nhận địa chỉ lan@ (mang theo thư đã có).
  updateUserPrimaryEmail: async (_flow: string, key: string, primaryEmail: string) => {
    calls.push(`rename ${key} -> ${primaryEmail}`);
    oldExists = false;
    addressOwned = true;
    const box = gmail.addMailbox(primaryEmail, { token: `token-${primaryEmail}` });
    for (const m of oldBox.messages()) box.add(m.raw, m.labelIds);
    return { id: 'u1', primaryEmail } as never;
  },
};
const creator = {
  insertUser: async (_flow: string, user: NewGoogleUser) => {
    calls.push(`insertUser ${user.primaryEmail}`);
    inserted.push(user);
    addressOwned = true;
    gmail.addMailbox(user.primaryEmail, { token: `token-${user.primaryEmail}` });
  },
};

let tick = Date.UTC(2026, 10, 7, 20);
const clock = { now: () => (tick += 1000), sleep: async () => {} };

let sequence = 0;
const raw = (to: string, n = ++sequence) =>
  `From: khach${n}@example.invalid\r\nTo: ${to}\r\nDate: ${new Date(Date.UTC(2026, 10, 1) + n * 60_000).toUTCString()}\r\nMessage-ID: <m${n}@example.invalid>\r\nSubject: Thu ${n}\r\n\r\nNoi dung ${n}\r\n`;

const own = async (): Promise<FakeMessage> => {
  const message = hubBox.add(raw(lanAddress), ['INBOX']);
  await pool.query(
    "INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at) VALUES ($1, $2, false, false, 'active', now())",
    [lanId, message.id],
  );
  return message;
};

const messageIdOf = (message: FakeMessage) => /Message-ID: (<[^>]+>)/.exec(message.raw)![1]!;
const countIn = (box: FakeMailbox, message: FakeMessage) => box.messages().filter((m) => m.raw.includes(messageIdOf(message))).length;

const steps = () => new ReturnStepsService(pool, directory, creator, { clock });
const service = () => new ReturnToMailboxService(pool, client, directory, gate, new AddressLock(pool), { sleep: async () => {}, steps: steps() });

describe('alias trở lại hộp thư thật, thứ tự bước (PLAN-4/TK-56)', () => {
  beforeAll(async () => {
    await gmail.start();
    client = new GmailMailClient(auth, { baseUrl: gmail.baseUrl });
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    await runMigrations(pool);
  }, 240_000);
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    await gmail.stop();
  });
  beforeEach(async () => {
    gmail.reset();
    sequence = 0;
    oldExists = true;
    groupExists = true;
    addressOwned = false;
    calls = [];
    inserted = [];
    beforeRemoveGroup = async () => {};
    await pool.query('DELETE FROM conversion');
    await pool.query('DELETE FROM admin_job');
    await pool.query('DELETE FROM alias_message_state');
    await pool.query('DELETE FROM import_run');
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    hubId = await seedHub(pool);
    hubAddress = (await pool.query<{ address: string }>('SELECT address FROM hub WHERE id = $1', [hubId])).rows[0]!.address;
    hubAddresses = [hubAddress];
    const lan = (await seedAccount(pool, { role: 'alias', hubId })).account;
    lanId = lan.id;
    lanAddress = lan.address;
    const job = await pool.query<{ id: string }>("INSERT INTO admin_job (kind, status) VALUES ('convert', 'done') RETURNING id");
    await pool.query('INSERT INTO conversion (job_id, employee_address, renamed_address, account_id) VALUES ($1, $2, $3, $4)', [job.rows[0]!.id, lanAddress, RENAMED, lanId]);
    hubBox = gmail.addMailbox(hubAddress, { token: `token-${hubAddress}` });
    oldBox = gmail.addMailbox(RENAMED, { token: `token-${RENAMED}` });
  });

  const writes = () => calls.filter((call) => !call.startsWith('get'));

  it('SPEC-3/AC-128 tài khoản cũ đã xóa: gỡ alias khỏi hub trước, rồi tạo tài khoản mới lan@, rồi chép; tài khoản mới có đủ 5 thư', async () => {
    oldExists = false;
    const mine: FakeMessage[] = [];
    for (let i = 0; i < 5; i += 1) mine.push(await own());

    const runId = await service().start(lanId);

    expect(writes()).toEqual([`deleteGroup ${lanAddress}`, `insertUser ${lanAddress}`]);
    const box = gmail.mailbox(lanAddress);
    expect(box.messages()).toHaveLength(5);
    for (const m of mine) expect(countIn(box, m)).toBe(1);
    expect(inserted[0]).toMatchObject({ primaryEmail: lanAddress, changePasswordAtNextLogin: true });
    const status = await steps().status(lanId, runId);
    expect(status.steps.map((s) => s.step)).toEqual(['alias_removed', 'created', 'copied']);
    expect(status.status).toBe('done');
  });

  it('SPEC-3/AC-144 tài khoản cũ đã xóa: lan@ được tạo qua users.insert với mật khẩu ngẫu nhiên không ai được báo và buộc đổi mật khẩu ở lần đăng nhập đầu', async () => {
    const google = new FakeGoogle();
    await google.start();
    const logged: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    const spies = [
      vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown, ...rest: unknown[]) => (logged.push(String(chunk)), write(chunk as string, ...(rest as []))) as never),
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logged.push(args.map(String).join(' ')))),
    ];
    try {
      oldExists = false;
      await own();
      const given = 'Nguyễn Thị';
      const family = 'X'.repeat(70);
      await pool.query('UPDATE account SET display_name = $1 WHERE id = $2', [`${given} ${family}`, lanId]);
      const real = new DirectoryClient(auth, { directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin, baseUrl: google.baseUrl });
      const responses: unknown[] = [];
      const viaGoogle = {
        insertUser: async (flow: never, user: NewGoogleUser) => {
          calls.push(`insertUser ${user.primaryEmail}`);
          responses.push(await real.insertUser(flow, user));
          addressOwned = true;
          gmail.addMailbox(user.primaryEmail, { token: `token-${user.primaryEmail}` });
        },
      };
      const runSteps = new ReturnStepsService(pool, directory, viaGoogle, { clock });
      const runId = await new ReturnToMailboxService(pool, client, directory, gate, new AddressLock(pool), { sleep: async () => {}, steps: runSteps }).start(lanId);

      const inserts = google.calls.filter((call) => call.operation === 'users.insert');
      expect(inserts).toHaveLength(1);
      expect(inserts[0]!.status).toBe(200);
      const body = inserts[0]!.body as { primaryEmail: string; password: string; changePasswordAtNextLogin: boolean; name: { givenName: string; familyName: string } };
      expect(body.primaryEmail).toBe(lanAddress);
      expect(body.changePasswordAtNextLogin).toBe(true);
      expect(body.name).toEqual({ givenName: given.slice(0, 60), familyName: 'X'.repeat(60) });
      expect(Buffer.from(body.password, 'base64url')).toHaveLength(24);
      const status = await runSteps.status(lanId, runId);
      expect(status.status).toBe('done');
      const rows = JSON.stringify((await pool.query('SELECT * FROM import_run')).rows);
      for (const seen of [JSON.stringify(responses), JSON.stringify(status), rows, logged.join('\n')]) expect(seen).not.toContain(body.password);
    } finally {
      for (const spy of spies) spy.mockRestore();
      await google.stop();
    }
  });

  it('SPEC-3/AC-129 thư tới giữa chép và gỡ alias được chép bù: thứ tự chép, gỡ, đổi tên, chép bù; 5 thư, 0 bản trùng', async () => {
    const mine: FakeMessage[] = [];
    for (let i = 0; i < 4; i += 1) mine.push(await own());
    let copiedBeforeRemove = -1;
    beforeRemoveGroup = async () => {
      copiedBeforeRemove = oldBox.messages().length;
      mine.push(await own());
    };

    const runId = await service().start(lanId);

    expect(copiedBeforeRemove).toBe(4);
    expect(writes()).toEqual([`deleteGroup ${lanAddress}`, `rename ${RENAMED} -> ${lanAddress}`]);
    const box = gmail.mailbox(lanAddress);
    expect(box.messages()).toHaveLength(5);
    for (const m of mine) expect(countIn(box, m)).toBe(1);
    const status = await steps().status(lanId, runId);
    expect(status.steps.map((s) => s.step)).toEqual(['copied', 'alias_removed', 'renamed', 'caught_up']);
  });

  it('SPEC-3/AC-130 trạng thái bước có thời điểm gỡ alias và đổi tên; tài liệu vận hành nêu chạy ngoài giờ làm việc và thư có thể bị trả lại', async () => {
    await own();
    const runId = await service().start(lanId);

    const status = await steps().status(lanId, runId);
    const at = (name: string) => status.steps.find((s) => s.step === name)?.at;
    expect(at('alias_removed')).toEqual(expect.any(String));
    expect(at('renamed')).toEqual(expect.any(String));
    expect(Date.parse(at('alias_removed')!)).toBeLessThan(Date.parse(at('renamed')!));
    expect(status.counts).toMatchObject({ copied: 1 });
    await expect(steps().status(lanId, '00000000-0000-0000-0000-000000000000')).rejects.toMatchObject({ status: 404 });

    const doc = readFileSync(DOC, 'utf8');
    expect(doc).toContain('ngoài giờ làm việc');
    expect(doc).toContain('bị trả lại cho người gửi');
  });

  it('SPEC-3/AC-81 alias bị gỡ khỏi hub (đọc lại thấy đã mất) trước khi tài khoản được đổi tên trở lại', async () => {
    for (let i = 0; i < 3; i += 1) await own();
    await service().start(lanId);

    const removed = calls.indexOf(`deleteGroup ${lanAddress}`);
    const confirmed = calls.indexOf(`getGroup ${lanAddress}`, removed);
    const renamed = calls.indexOf(`rename ${RENAMED} -> ${lanAddress}`);
    expect(removed).toBeGreaterThanOrEqual(0);
    expect(confirmed).toBeGreaterThan(removed);
    expect(renamed).toBeGreaterThan(confirmed);
    expect(gmail.mailbox(lanAddress).messages()).toHaveLength(3);
  });
});
