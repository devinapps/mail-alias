import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import pino from 'pino';
import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { PG_POOL } from '../../src/db/db.module';
import { GoogleAuthService } from '../../src/google/google-auth.service';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { ImpersonationGate } from '../../src/google/impersonation-gate';
import type { TokenProvider } from '../../src/google/token-provider';
import { ImportController } from '../../src/mail-import/import.controller';
import { ImportDryRunService } from '../../src/mail-import/import-dry-run.service';
import { ImportRunRepository } from '../../src/mail-import/import-run.repository';
import { BASE_CONFIG_VALUES } from '../support/base-config';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';
import { FakeGmail, type FakeMailbox } from '../support/fake-gmail';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-50, DSN-1/API-82, API-83, RZ-70: chạy thử chép hộp thư nhân viên trên AppModule thật + Postgres thật; Gmail giả (HTTP thật).
// Cổng mạo danh thật: hộp thư nhân viên chỉ đọc được trong luồng conversion khi lượt chạy thử cấp quyền.
const PASSWORD = 'Aa1!aaaa';
const EM = testAddress('em.vo');
const SECRET_SUBJECT = 'Bao gia bi mat';
const SECRET_SENDER = testAddress('khach.hang');
const SECRET_BODY = 'Noi dung rieng tu';

const gmail = new FakeGmail();
let emBox: FakeMailbox;
const gate = new ImpersonationGate({
  logger: pino({ level: 'silent' }),
  hubAddresses: () => [],
  directoryAdmin: BASE_CONFIG_VALUES.directoryAdmin,
  probeMailboxes: [],
  linkedMailboxes: [],
});
const tokenProvider = { getToken: async (request: { subject: string }) => `token-${request.subject}` } as unknown as TokenProvider;

@Global()
@Module({
  controllers: [ImportController],
  providers: [
    { provide: ImpersonationGate, useValue: gate },
    { provide: GoogleAuthService, useFactory: () => new GoogleAuthService(gate, tokenProvider) },
    { provide: GmailMailClient, inject: [GoogleAuthService], useFactory: (auth: GoogleAuthService) => new GmailMailClient(auth, { baseUrl: gmail.baseUrl }) },
    { provide: ImportRunRepository, inject: [PG_POOL], useFactory: (pool: Pool) => new ImportRunRepository(pool) },
    {
      provide: ImportDryRunService,
      inject: [PG_POOL, ImportRunRepository, GmailMailClient, ImpersonationGate],
      useFactory: (pool: Pool, runs: ImportRunRepository, mail: GmailMailClient, impersonation: ImpersonationGate) => new ImportDryRunService(pool, runs, mail, impersonation),
    },
  ],
  exports: [GoogleAuthService, GmailMailClient],
})
class ImportTestModule {}

const raw = (labels: string, index: number): string =>
  `From: ${SECRET_SENDER}\r\nTo: ${EM}\r\nSubject: ${SECRET_SUBJECT} ${labels} ${index}\r\nContent-Type: text/plain\r\n\r\n${SECRET_BODY} ${index}\r\n`;

const WRITE_OPERATIONS = ['messages.modify', 'messages.send', 'messages.import'];

describe('chạy thử chép hộp thư nhân viên (PLAN-4/TK-50)', () => {
  let harness: Harness;
  let pool: Pool;
  let cookie: string;

  beforeAll(async () => {
    await gmail.start();
    harness = await startHarness([ImportTestModule]);
    pool = harness.pool;
    // import_run (0006) và message_ownership (0007) không nằm trong nhóm migration của harness: áp riêng trên DB của harness.
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0006_import_staged.sql'), 'utf8'));
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0007_mail.sql'), 'utf8'));
    const admin = (await seedAccount(pool, { role: 'admin', hubId: null })).account;
    cookie = await login(admin.address);
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await gmail.stop();
  });
  beforeEach(async () => {
    gmail.reset();
    emBox = gmail.addMailbox(EM, { token: `token-${EM}` });
    await pool.query('DELETE FROM import_run');
    await pool.query("DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE role = 'alias')");
    await pool.query("DELETE FROM account WHERE role = 'alias'");
    await pool.query('DELETE FROM hub');
  });

  async function login(address: string): Promise<string> {
    const response = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  const post = (body: unknown, session = cookie) =>
    fetch(`${harness.baseUrl}/api/admin/imports`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: session }, body: JSON.stringify(body) });
  const getRun = (runId: string, session = cookie) => fetch(`${harness.baseUrl}/api/admin/imports/${runId}`, { headers: { cookie: session } });

  // 100 thư: 50 Inbox, 20 đã gửi, 15 đã lưu trữ, 10 spam, 5 thùng rác; thêm 2 draft.
  const seedHundred = (): void => {
    const groups: [string[], number][] = [
      [['INBOX', 'UNREAD'], 50],
      [['SENT'], 20],
      [[], 15],
      [['SPAM'], 10],
      [['TRASH'], 5],
      [['DRAFT'], 2],
    ];
    for (const [labels, count] of groups) for (let index = 0; index < count; index += 1) emBox.add(raw(labels.join('-') || 'ARCHIVED', index), labels);
  };

  it('SPEC-3/AC-113 hộp thư 100 thư: chạy thử chỉ trả số thư theo view đích (Inbox, Sent, Imported), không tiêu đề, người gửi hay nội dung, không ghi gì vào hai hộp thư', async () => {
    seedHundred();
    const ownershipBefore = (await pool.query('SELECT COUNT(*)::int AS n FROM message_ownership')).rows[0].n as number;

    const created = await post({ source_mailbox: EM, dry_run: true });
    expect(created.status).toBe(201);
    const { import_run_id: runId } = (await created.json()) as { import_run_id: string };
    const response = await getRun(runId);
    expect(response.status).toBe(200);
    const text = await response.text();

    expect(JSON.parse(text)).toEqual({
      id: runId,
      dry_run: true,
      status: 'done',
      view_counts: { inbox: 50, sent: 20, imported: 30 },
      source_counts: { inbox: 50, sent: 20, archived: 15, spam: 10, trash: 5 },
      skipped: 0,
      drafts: 2,
      errors: 0,
    });
    for (const secret of [SECRET_SUBJECT, SECRET_SENDER, SECRET_BODY, EM]) expect(text).not.toContain(secret);
    // Không lưu tiêu đề, người gửi hay nội dung (DSN-1/DM-33).
    expect(JSON.stringify((await pool.query('SELECT * FROM import_run')).rows)).not.toContain(SECRET_SUBJECT);
    // Chạy thử không ghi gì vào hai hộp thư: không gọi ghi Gmail, nguồn còn nguyên, không bản ghi sở hữu nào.
    expect(gmail.calls.filter((call) => WRITE_OPERATIONS.includes(call.operation))).toEqual([]);
    expect(emBox.messages()).toHaveLength(102);
    expect((await pool.query('SELECT COUNT(*)::int AS n FROM message_ownership')).rows[0].n).toBe(ownershipBefore);
    // Cổng mạo danh: quyền luồng conversion được gỡ khi lượt chạy thử kết thúc.
    await expect(gate.assertAllowed('conversion', EM)).rejects.toThrow();
  });

  it('SPEC-3/AC-113 địa chỉ đã là alias: 409, không đọc hộp thư nguồn', async () => {
    await seedAccount(pool, { address: EM, role: 'alias', hubId: null });

    const response = await post({ source_mailbox: EM, dry_run: true });

    expect(response.status).toBe(409);
    expect(gmail.calls).toEqual([]);
    expect((await pool.query('SELECT 1 FROM import_run')).rowCount).toBe(0);
  });

  it('SPEC-3/AC-113 phiên alias bị từ chối 403 (SPEC-3/P-08); run không có thì 404', async () => {
    const alias = (await seedAccount(pool, { role: 'alias', hubId: await seedHub(pool) })).account;
    const aliasCookie = await login(alias.address);

    expect((await post({ source_mailbox: EM, dry_run: true }, aliasCookie)).status).toBe(403);
    expect((await getRun('00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
  // SRC-67#L20: chuyển địa chỉ và xóa tài khoản cũ sang PLAN-3/TK-57; hai route cũ không còn.
  it('DSN-1/API-84 DSN-1/API-85 gỡ route: POST /api/admin/imports/{runId}/cutover và DELETE /api/admin/imports/{runId}/old-account trả 404', async () => {
    const runId = '00000000-0000-4000-8000-000000000000';
    const headers = { 'content-type': 'application/json', cookie };
    expect((await fetch(`${harness.baseUrl}/api/admin/imports/${runId}/cutover`, { method: 'POST', headers, body: '{}' })).status).toBe(404);
    expect((await fetch(`${harness.baseUrl}/api/admin/imports/${runId}/old-account`, { method: 'DELETE', headers })).status).toBe(404);
  });
});
