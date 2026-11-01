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
import { TempFileCleanupJob } from '../../src/temp-files/temp-file-cleanup.job';
import { testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail } from '../support/fake-gmail';
import { seedMailAlias, seedMailHub, type MailHubFixture } from '../support/mail-fixtures';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-42, DSN-1/DEC-21, RZ-64: last_used_at là lần dùng cuối; bản tạm không dùng quá 59 phút thì không còn (đồng hồ giả lập của SendService và job).
const PASSWORD = 'Aa1!aaaa';
const T0 = new Date('2030-01-01T00:00:00.000Z');
const at = (minutes: number, seconds = 0): Date => new Date(T0.getTime() + (minutes * 60 + seconds) * 1000);

describe('vòng đời bản tạm (PLAN-4/TK-42)', () => {
  const fake = new FakeGmail();
  let harness: Harness;
  let pool: Pool;
  let hub: MailHubFixture;
  let alias: { id: string; address: string; cookie: string };
  let client: GmailMailClient;
  let tempDir: string;
  let job: TempFileCleanupJob;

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

  // Bản tạm đã tải đủ, tạo và dùng lần cuối lúc `usedAt`.
  const stage = async (name: string, usedAt: Date): Promise<{ id: string; path: string }> => {
    const id = randomUUID();
    const path = join(tempDir, id);
    writeFileSync(path, 'ZZ-BYTES');
    await pool.query(
      'INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path, bytes_received, last_used_at) VALUES ($1, $2, $3, $4, 8, $5, $6, 8, $7)',
      [id, alias.id, 'draft', name, 'application/octet-stream', path, usedAt],
    );
    return { id, path };
  };
  const send = (key: string, uploadIds: string[]) =>
    fetch(`${harness.baseUrl}/api/mail/send`, {
      method: 'POST',
      headers: { cookie: alias.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: key, to: [testAddress('x')], subject: 'Chao', bodyText: 'Noi dung', uploadIds }),
    });
  const remaining = async (): Promise<number> => (await pool.query('SELECT 1 FROM staged_file WHERE alias_id = $1', [alias.id])).rowCount ?? 0;

  beforeAll(async () => {
    await fake.start();
    tempDir = mkdtempSync(join(tmpdir(), 'lifecycle-'));
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0007_mail.sql', '0040_mail_support.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    client = new GmailMailClient({ getAccessToken: async () => 'test-token' }, { baseUrl: fake.baseUrl });
    job = new TempFileCleanupJob(pool);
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

  // Đồng hồ của SendService (phiên đăng nhập dùng đồng hồ thật nên không giả lập Date toàn cục).
  const setClock = (when: Date): void => {
    (harness.app.get(SendService) as unknown as { now: () => Date }).now = () => when;
  };

  // Lần gửi lỗi (422: alias chưa là send-as) vẫn là một lần dùng.
  const failedSend = async (key: string, ids: string[], when: Date): Promise<void> => {
    setClock(when);
    hub.mailbox.setSendAs([]);
    expect((await send(key, ids)).status).toBe(422);
    hub.mailbox.setSendAs([sendAsEntry(alias.address)]);
  };

  it('SPEC-3/AC-46: bản tạm không ai dùng bị xóa ở t + 1 giờ 1 phút', async () => {
    const file = await stage('a.html', at(0));
    expect(await job.cleanup(at(30))).toBe(0);
    expect(await remaining()).toBe(1);
    expect(await job.cleanup(at(61))).toBe(1);
    expect(await remaining()).toBe(0);
    expect(existsSync(file.path)).toBe(false);
  });

  it('SPEC-3/AC-110: Retry lúc t + 1 giờ 40 phút sau lần gửi lỗi lúc t + 50 phút gửi không tải lại; bản dùng cuối t + 10 phút đã mất ở t + 1 giờ 11 phút', async () => {
    const first = await stage('mot.txt', at(0));
    const second = await stage('hai.txt', at(10));
    await failedSend('k110-a', [first.id], at(50));
    expect(await job.cleanup(at(71))).toBe(1);
    expect(existsSync(second.path)).toBe(false);
    expect(existsSync(first.path)).toBe(true);
    setClock(at(100));
    const retry = await send('k110-a', [first.id]);
    expect(retry.status).toBe(200);
    expect(hub.mailbox.sent).toHaveLength(1);
    expect(hub.mailbox.sent[0]!.raw).toContain('mot.txt');
    expect(await remaining()).toBe(0);
  });

  it('SPEC-3/AC-136: Retry lúc t + 58 phút 59 giây gửi không tải lại, lúc t + 59 phút 1 giây phải tải lại', async () => {
    const early = await stage('som.txt', at(0));
    const late = await stage('muon.txt', at(0));
    await failedSend('k136-a', [early.id], at(0));
    await failedSend('k136-b', [late.id], at(0));
    setClock(at(58, 59));
    const ok = await send('k136-a', [early.id]);
    expect(ok.status).toBe(200);
    expect(hub.mailbox.sent[0]!.raw).toContain('som.txt');
    setClock(at(59, 1));
    const gone = await send('k136-b', [late.id]);
    expect(gone.status).toBe(409);
    expect(hub.mailbox.sent).toHaveLength(1);
    expect(await job.cleanup(at(60))).toBe(1);
    expect(await remaining()).toBe(0);
    expect(existsSync(late.path)).toBe(false);
  });
});
