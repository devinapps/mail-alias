import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { AuthService } from '../../src/auth/auth.service';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 300_000;
const SAMPLES = 100;
const CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n';

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

describe('thời gian xử lý đăng nhập (SPEC-1/R-02, DSN-1/RZ-02)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let close: () => Promise<void>;
  let service: AuthService;
  let hasher: PasswordHasher;
  const known: string[] = [];

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    dir = mkdtempSync(join(tmpdir(), 'login-timing-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^000[1-4]_/.test(name))) {
      writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
    }
    await runMigrations(pool, { dir });
    writeFileSync(join(dir, 'config.yaml'), CONFIG);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
    process.env.DATABASE_URL = database.connectionUri;

    @Module({ imports: [AppModule] })
    class RootModule {}
    const context = await NestFactory.createApplicationContext(RootModule, { logger: false });
    close = () => context.close();
    service = context.get(AuthService, { strict: false });

    // Mỗi phía dùng địa chỉ khác nhau ở mỗi lần đo: không lần nào dính khóa tạm theo tài khoản của TK-06.
    const hubId = await seedHub(pool);
    hasher = context.get(PasswordHasher, { strict: false });
    for (let i = 0; i < SAMPLES + 1; i += 1) known.push((await seedAccount(pool, { hubId, address: testAddress(`known${i}`) }, hasher)).account.address);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await close?.();
    await pool?.end();
    await database?.drop();
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  // Mỗi lần thử từ một IP riêng: hơn 200 lần thất bại từ một IP sẽ dính khóa theo nguồn (TK-07) và làm phép đo vô nghĩa.
  let sourceSerial = 0;
  const nextIp = (): string => {
    sourceSerial += 1;
    return `10.${Math.floor(sourceSerial / 65_536) % 256}.${Math.floor(sourceSerial / 256) % 256}.${sourceSerial % 256}`;
  };
  const attempt = async (address: string, password: string): Promise<number> => {
    const start = performance.now();
    await expect(service.login({ address, password }, nextIp())).rejects.toMatchObject({ status: 401 });
    return performance.now() - start;
  };

  // Ngưỡng 50 ms của spec rộng hơn thời gian một lần Argon2id trên máy nhanh, nên riêng phép đo không bắt được việc bỏ băm giả:
  // kiểm thẳng rằng mỗi nhánh thất bại chạy đúng một lần xác minh mật khẩu (DSN-1/RZ-02).
  it('SPEC-1/AC-03 địa chỉ không tồn tại chạy đúng một lần băm giả, mật khẩu sai chạy đúng một lần verify trên băm thật, địa chỉ rỗng cũng một lần', async () => {
    const calls = { verify: 0, unknown: 0 };
    const verify = hasher.verify.bind(hasher);
    const unknown = hasher.verifyUnknownAccount.bind(hasher);
    hasher.verify = async (hash, password) => {
      calls.verify += 1;
      return verify(hash, password);
    };
    hasher.verifyUnknownAccount = async (password) => {
      calls.unknown += 1;
      return unknown(password);
    };
    try {
      const run = async (address: string) => {
        calls.verify = 0;
        calls.unknown = 0;
        await attempt(address, 'Sai1!sai');
        return { ...calls };
      };
      expect(await run(testAddress('khong-ton-tai'))).toEqual({ verify: 0, unknown: 1 });
      expect(await run(known[0]!)).toEqual({ verify: 1, unknown: 0 });
      expect(await run('')).toEqual({ verify: 0, unknown: 1 });
    } finally {
      hasher.verify = verify;
      hasher.verifyUnknownAccount = unknown;
    }
  });

  it('SPEC-1/AC-03 qua 100 lần đo mỗi phía, trung vị thời gian xử lý của địa chỉ không tồn tại và mật khẩu sai chênh nhau dưới 50 ms', async () => {
    await attempt(known[SAMPLES]!, 'Sai1!sai');
    await attempt(testAddress('warmup'), 'Sai1!sai');

    const unknownTimes: number[] = [];
    const wrongTimes: number[] = [];
    // Xen kẽ hai phía để nhiễu của máy chia đều cho cả hai.
    for (let i = 0; i < SAMPLES; i += 1) {
      unknownTimes.push(await attempt(testAddress(`nobody${i}`), 'Sai1!sai'));
      wrongTimes.push(await attempt(known[i]!, 'Sai1!sai'));
    }
    const difference = Math.abs(median(unknownTimes) - median(wrongTimes));
    expect(difference, `trung vị ${median(unknownTimes).toFixed(1)} ms (không tồn tại) so với ${median(wrongTimes).toFixed(1)} ms (sai mật khẩu)`).toBeLessThan(50);
  }, 120_000);
});
