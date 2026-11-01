import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { createLogger } from '../../src/common/logging/logger';
import { SendService } from '../../src/mail/send.service';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-60, SPEC-3/R-29, DSN-1/RZ-73: quét log thu được (stdout của api) sau khi gửi, đọc thư và cho Gmail lỗi.
const PASSWORD = 'ZZ-Pass-91!';
const MARK = 'ZZ-MARK-91';

describe('log không chứa nội dung mail (PLAN-4/TK-60)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let client: GmailMailClient;
  let alias: { id: string; address: string };
  let cookie: string;
  let sessionToken: string;
  let tempDir: string;
  let written: string[];
  let restore: () => void;
  const peer = testAddress('minh');

  const sendAsEntry = (address: string) => ({ sendAsEmail: address, displayName: '', isPrimary: false, isDefault: false, verificationStatus: 'accepted' as const });
  const captureStdout = (): void => {
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array, ...rest: unknown[]) => {
      written.push(chunk.toString());
      return (original as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof process.stdout.write;
    restore = () => {
      process.stdout.write = original;
    };
  };
  const stage = async (name: string, content: Buffer): Promise<string> => {
    const id = randomUUID();
    const path = join(tempDir, id);
    writeFileSync(path, content);
    await pool.query('INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path, bytes_received) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [id, alias.id, 'd91', name, content.length, 'text/plain', path, content.length]);
    return id;
  };
  const api = (path: string, init: RequestInit = {}) => fetch(`${harness.baseUrl}/api/mail${path}`, { ...init, headers: { cookie, 'content-type': 'application/json' } });
  const send = (key: string, body: Record<string, unknown> = {}) =>
    api('/send', { method: 'POST', body: JSON.stringify({ idempotencyKey: key, to: [peer], subject: `Tieu de ${MARK}`, bodyText: `Noi dung ${MARK}`, ...body }) });

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'log-scan-'));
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
    written = [];
    fake.reset();
    (harness.app.get(SendService) as unknown as { client: GmailMailClient }).client = client;
    hub = await seedMailHub(pool, fake);
    const { account } = await seedMailAlias(pool, hub.hubId, { address: testAddress(`lan${Date.now()}`), password: PASSWORD });
    alias = { id: account.id, address: account.address };
    hub.mailbox.setSendAs([sendAsEntry(alias.address)]);
    captureStdout();
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: alias.address, password: PASSWORD }),
    });
    expect(login.status).toBe(200);
    cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
    sessionToken = cookie.slice(cookie.indexOf('=') + 1);
  });
  afterEach(() => restore());

  const scan = (): string => written.join('');

  it('SPEC-3/AC-59: gửi và đọc thư có ZZ-MARK-91 trong tiêu đề, nội dung, tên tệp, đăng nhập bằng ZZ-Pass-91! thì log không chứa chúng hay token phiên', async () => {
    const upload = await stage(`${MARK}.txt`, Buffer.from(MARK));
    const sent = await send('draft-59', { uploadIds: [upload] });
    expect(sent.status).toBe(200);
    // Cho Gmail lỗi để có dòng log của đường lỗi (SendService, bộ lọc lỗi).
    fake.failNext('messages.send', { status: 500 });
    await send('draft-59-fail');
    await api('/threads?view=sent');
    await api(`/search?q=${encodeURIComponent(MARK)}`);
    const log = scan();
    expect(log.length).toBeGreaterThan(0);
    for (const secret of [MARK, PASSWORD, sessionToken]) expect(log).not.toContain(secret);
  });

  it('SPEC-3/AC-117: lan gửi cho minh thì log (kể cả dòng lỗi) không chứa địa chỉ nguyên dạng, chỉ dạng che', async () => {
    await send('draft-117');
    fake.failNext('messages.send', { status: 500 });
    await send('draft-117-fail');
    // Dòng log mà mã mail ghi khi có địa chỉ trong ngữ cảnh (logger của module mail).
    createLogger().child({ component: 'mail' }).info({ from: alias.address, to: [peer] }, `gửi ${alias.address} tới ${peer}`);
    const log = scan();
    expect(log).not.toContain(alias.address);
    expect(log).not.toContain(peer);
    expect(log).toMatch(/l\*\*\*@example\.invalid/);
    expect(log).toMatch(/m\*\*\*@example\.invalid/);
  });
});
