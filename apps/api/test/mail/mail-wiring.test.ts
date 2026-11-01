import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STAGED_FILE_CLEANER } from '../../src/accounts/account-delete.service';
import { AppModule } from '../../src/app.module';
import type { AppConfig } from '../../src/common/config/config.schema';
import type { SsmClient } from '../../src/common/config/secrets';
import { DbModule } from '../../src/db/db.module';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { DirectoryClient } from '../../src/google/directory.client';
import { GmailMailClient } from '../../src/google/gmail-mail.client';
import { GmailSendAsClient } from '../../src/google/gmail.client';
import { GoogleAuthService, type GoogleAccessRequest } from '../../src/google/google-auth.service';
import { LINK_SIGNING_KEY } from '../../src/mail/attachment-list';
import { SSM_CLIENT, loadMailSigningKey } from '../../src/mail/mail.module';
import { UNDO_SIGNING_KEY } from '../../src/mail/thread-actions.service';
import { READ_BACK_CLOCK } from '../../src/provisioning/cleanup/resource-remover';
import type { ReadBackClock } from '../../src/google/read-back';
import { signAttachmentLink, verifyAttachmentLink } from '../../src/temp-files/signed-link';
import { TempFileStore } from '../../src/temp-files/temp-file-store';
import { UploadService } from '../../src/temp-files/upload.service';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { startHarness, type Harness, testSsm } from '../support/app-harness';
import { BASE_CONFIG, BASE_CONFIG_VALUES } from '../support/base-config';
import { FakeClock, FakeGoogle } from '../support/fake-google';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-4/TK-61, DSN-1/DM-40, DSN-1/CMP-12: cấu hình và module mail nối vào ứng dụng đang chạy.
const KEY_VALUE = 'khoa-ky-dung-chung-cua-moi-truong';
const fakeSsm = (values: Record<string, string>): SsmClient => testSsm(values);

// Module toàn cục cấp client SSM giả cho MailModule (không có AWS trong test); mỗi instance dùng một giá trị.
const ssmModule = (ssm: SsmClient) => {
  @Global()
  @Module({ providers: [{ provide: SSM_CLIENT, useValue: ssm }], exports: [SSM_CLIENT] })
  class FakeSsmModule {}
  @Module({ imports: [AppModule, FakeSsmModule] })
  class Root {}
  return Root;
};

describe('PLAN-4/TK-61 nối cấu hình mail vào AppModule', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let dir: string;

  const writeConfig = (text: string): void => {
    writeFileSync(join(dir, 'config.yaml'), text);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'mail-wiring-'));
    process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1:1/unused';
  });
  beforeEach(() => writeConfig(BASE_CONFIG));
  afterAll(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  it('DSN-1/DM-40 UNDO_SIGNING_KEY và LINK_SIGNING_KEY là giá trị của tham số mail.signing_key_param, link ký ở instance A đọc được ở instance B cùng khóa', async () => {
    const values = { [BASE_CONFIG_VALUES.mailSigningKeyParam]: KEY_VALUE };
    const a = await NestFactory.createApplicationContext(ssmModule(fakeSsm(values)), { logger: false });
    const b = await NestFactory.createApplicationContext(ssmModule(fakeSsm(values)), { logger: false });
    try {
      expect(a.get(LINK_SIGNING_KEY, { strict: false })).toBe(KEY_VALUE);
      expect(a.get(UNDO_SIGNING_KEY, { strict: false })).toBe(KEY_VALUE);
      const claims = { aliasId: randomUUID(), messageId: 'm1', partId: '1', exp: Date.now() + 60_000 };
      const token = signAttachmentLink(a.get<string>(LINK_SIGNING_KEY, { strict: false }), claims);
      expect(verifyAttachmentLink(b.get<string>(LINK_SIGNING_KEY, { strict: false }), token, Date.now())).toEqual({ kind: 'ok', claims });
    } finally {
      await a.close();
      await b.close();
    }
  });

  it('DSN-1/DM-40 thiếu tham số mail.signing_key_param trong SSM thì thoát mã 1 và nêu tên khóa, không nêu giá trị nào', async () => {
    const logs: string[] = [];
    const exit = ((code: number) => {
      throw new Error(`exit ${code}`);
    }) as (code: number) => never;
    const parsed = { mail: { signing_key_param: BASE_CONFIG_VALUES.mailSigningKeyParam }, google: { aws_region: BASE_CONFIG_VALUES.awsRegion } } as AppConfig;
    await expect(loadMailSigningKey(parsed, fakeSsm({}), { exit, log: (line) => logs.push(line) })).rejects.toThrow('exit 1');
    expect(logs.join('\n')).toContain('mail.signing_key_param');
    expect(logs.join('\n')).toContain(BASE_CONFIG_VALUES.mailSigningKeyParam);
  });

  it('DSN-1/CMP-12 TempFileStore dùng mail.temp_dir và QuotaService nhận limits.unsent_upload_per_alias_bytes từ cấu hình', async () => {
    writeConfig(`${BASE_CONFIG}limits:\n  unsent_upload_per_alias_bytes: 1000\n`);
    const context = await NestFactory.createApplicationContext(ssmModule(fakeSsm({ [BASE_CONFIG_VALUES.mailSigningKeyParam]: KEY_VALUE })), { logger: false });
    try {
      expect(context.get(TempFileStore, { strict: false }).pathFor('x')).toBe(join(BASE_CONFIG_VALUES.mailTempDir, 'x'));
      const quota = (context.get(UploadService, { strict: false }) as unknown as { quota: { unsentLimit: number } }).quota;
      expect(quota.unsentLimit).toBe(1000);
    } finally {
      await context.close();
    }
  });

  it('DSN-1/DM-40 migration 0040_mail_support.sql nằm trong thư mục migration mà bộ chạy thật đọc', () => {
    expect(readdirSync(MIGRATIONS_DIR)).toContain('0040_mail_support.sql');
    expect(existsSync(join(MIGRATIONS_DIR, '0040_mail_support.sql'))).toBe(true);
  });
});

// Cổng dọn tệp tạm thật: không cấp STAGED_FILE_CLEANER giả, AppModule tự cấp (TempFilesModule).
const PASSWORD = 'Aa1!aaaa';
const HUB = testAddress('hub-wiring');
const ADMIN = testAddress('dir-admin');
const ALIAS = testAddress('wiring.alias');
const clock = new FakeClock();
const fake = new FakeGoogle({ clock });
const tokens = { getAccessToken: async (request: GoogleAccessRequest): Promise<string> => `tok-${request.mailbox}` };
const timer: ReadBackClock = {
  now: clock.now,
  sleep: async (ms) => {
    clock.advance(ms);
  },
};

@Global()
@Module({
  imports: [DbModule],
  providers: [
    { provide: GoogleAuthService, useValue: tokens },
    { provide: DirectoryClient, useFactory: () => new DirectoryClient(tokens, { directoryAdmin: ADMIN, baseUrl: fake.baseUrl, groupsSettingsBaseUrl: fake.baseUrl }) },
    { provide: GmailMailClient, useFactory: () => new GmailMailClient(tokens, { baseUrl: fake.baseUrl }) },
    { provide: GmailSendAsClient, useFactory: () => new GmailSendAsClient(tokens, { baseUrl: fake.baseUrl }) },
    { provide: READ_BACK_CLOCK, useValue: timer },
  ],
  exports: [GoogleAuthService, DirectoryClient, GmailMailClient, GmailSendAsClient, READ_BACK_CLOCK],
})
class DeleteTestModule {}

describe('PLAN-4/TK-61 STAGED_FILE_CLEANER thật cho xóa alias (DSN-1/CMP-12)', () => {
  let harness: Harness;
  let pool: Pool;
  let tmp: string;

  beforeAll(async () => {
    await fake.start();
    harness = await startHarness([DeleteTestModule]);
    pool = harness.pool;
    await pool.query(readFileSync(join(MIGRATIONS_DIR, '0006_import_staged.sql'), 'utf8'));
    tmp = mkdtempSync(join(tmpdir(), 'wiring-staged-'));
  }, 240_000);
  afterAll(async () => {
    await harness?.close();
    await fake.stop();
    rmSync(tmp, { recursive: true, force: true });
  });
  afterEach(() => fake.reset());

  it('DSN-1/CMP-12 AppModule cấp STAGED_FILE_CLEANER và xóa alias còn staged_file thì xóa được: dòng staged_file và tệp trên đĩa của alias đều mất', async () => {
    expect(harness.app.get(STAGED_FILE_CLEANER, { strict: false })).toBeDefined();
    const hubId = await seedHub(pool, { address: HUB });
    fake.addUser(HUB);
    fake.addMailbox(HUB, { token: `tok-${HUB}` });
    const { account: alias } = await seedAccount(pool, { address: ALIAS, hubId, state: 'disabled' });
    const { account: other } = await seedAccount(pool, { hubId });
    fake.addGroup(ALIAS, { members: [HUB] });
    fake.addMailbox(HUB, { token: `tok-${HUB}`, sendAs: [{ sendAsEmail: ALIAS }] });
    const mine = join(tmp, 'mine');
    const theirs = join(tmp, 'theirs');
    writeFileSync(mine, 'abc');
    writeFileSync(theirs, 'xyz');
    for (const [aliasId, path] of [[alias.id, mine], [other.id, theirs]] as const) {
      await pool.query(`INSERT INTO staged_file (alias_id, draft_id, original_name, size, content_type, disk_path) VALUES ($1, 'd1', 'a.txt', 3, 'text/plain', $2)`, [aliasId, path]);
    }
    const admin = await seedAccount(pool, { role: 'admin', hubId: null, password: PASSWORD });
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: admin.account.address, password: PASSWORD }),
    });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;

    const response = await fetch(`${harness.baseUrl}/api/admin/accounts/${alias.id}`, { method: 'DELETE', headers: { cookie, 'x-confirm-address': ALIAS } });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect((await pool.query('SELECT 1 FROM staged_file WHERE alias_id = $1', [alias.id])).rowCount).toBe(0);
    expect((await pool.query('SELECT 1 FROM staged_file WHERE alias_id = $1', [other.id])).rowCount).toBe(1);
    expect(existsSync(mine)).toBe(false);
    expect(existsSync(theirs)).toBe(true);
  });
});
