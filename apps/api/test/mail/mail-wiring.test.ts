import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type IncomingHttpHeaders } from 'node:http';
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
import { SSM_CLIENT, createSsmClient, loadMailSigningKey } from '../../src/mail/mail.module';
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

// PLAN-4/TK-62, DSN-1/IC-07: chạy local không có AWS: điểm cuối SSM đổi được bằng biến chuẩn AWS_ENDPOINT_URL_SSM, mặc định vẫn là SSM thật.
describe('createSsmClient: điểm cuối SSM (PLAN-4/TK-62)', () => {
  const saved = { endpoint: process.env.AWS_ENDPOINT_URL_SSM, key: process.env.AWS_ACCESS_KEY_ID, secret: process.env.AWS_SECRET_ACCESS_KEY };
  afterEach(() => {
    for (const [name, value] of [['AWS_ENDPOINT_URL_SSM', saved.endpoint], ['AWS_ACCESS_KEY_ID', saved.key], ['AWS_SECRET_ACCESS_KEY', saved.secret]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    vi.unstubAllGlobals();
  });

  const capture = async (): Promise<{ url: string; requests: Array<{ headers: IncomingHttpHeaders; body: string }>; close: () => Promise<void> }> => {
    const requests: Array<{ headers: IncomingHttpHeaders; body: string }> = [];
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        requests.push({ headers: request.headers, body });
        response.setHeader('content-type', 'application/x-amz-json-1.1');
        response.end(JSON.stringify({ Parameter: { Value: 'khoa-tu-ssm-gia' } }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    return { url: `http://127.0.0.1:${port}`, requests, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
  };

  it('DSN-1/IC-07: có AWS_ENDPOINT_URL_SSM thì gọi điểm cuối đó và ký SigV4 theo host của nó', async () => {
    process.env.AWS_ACCESS_KEY_ID = 'local';
    process.env.AWS_SECRET_ACCESS_KEY = 'local';
    const fake = await capture();
    process.env.AWS_ENDPOINT_URL_SSM = fake.url;
    try {
      const result = await createSsmClient('ap-southeast-1').getParameter({ Name: '/local/secrets/mail-signing-key', WithDecryption: true });
      expect(result.Parameter?.Value).toBe('khoa-tu-ssm-gia');
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0]!.headers['x-amz-target']).toBe('AmazonSSM.GetParameter');
      expect(fake.requests[0]!.headers.host).toBe(new URL(fake.url).host);
      expect(fake.requests[0]!.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=local\/\d{8}\/ap-southeast-1\/ssm\/aws4_request, SignedHeaders=.*host.*, Signature=[0-9a-f]{64}$/);
    } finally {
      await fake.close();
    }
  });

  it('DSN-1/IC-07: không đặt biến thì vẫn gọi SSM thật của khu vực (https://ssm.<khu vực>.amazonaws.com/)', async () => {
    process.env.AWS_ACCESS_KEY_ID = 'local';
    process.env.AWS_SECRET_ACCESS_KEY = 'local';
    delete process.env.AWS_ENDPOINT_URL_SSM;
    const fetched: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return new Response(JSON.stringify({ Parameter: { Value: 'x' } }), { status: 200 });
    });
    await createSsmClient('ap-southeast-1').getParameter({ Name: '/p', WithDecryption: true });
    expect(fetched).toEqual(['https://ssm.ap-southeast-1.amazonaws.com/']);
  });
});
