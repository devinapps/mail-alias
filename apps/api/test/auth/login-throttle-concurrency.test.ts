import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedAccount, seedHub } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 180_000;
// Mỗi test chạy hàng chục request Argon2id; khi cả bộ test chạy song song trên một máy, 5 giây mặc định không đủ.
const TEST_TIMEOUT_MS = 60_000;
const PASSWORD = 'Aa1!aaaa';
const WRONG = 'Sai1!sai';
const CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n';

// Giờ thật (không đồng hồ giả): khóa tư vấn của DSN-1/RZ-12 phải tuần tự hóa các request thật sự chạy song song.
describe('khóa tạm: đồng thời (DSN-1/RZ-12)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let app: NestExpressApplication;
  let baseUrl: string;
  let hubId: string;
  let testStart: Date;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri, max: 20 });
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    dir = mkdtempSync(join(tmpdir(), 'throttle-concurrency-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^000[1-4]_/.test(name))) {
      writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
    }
    await runMigrations(pool, { dir });
    writeFileSync(join(dir, 'config.yaml'), CONFIG);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
    process.env.DATABASE_URL = database.connectionUri;

    @Module({ imports: [AppModule] })
    class RootModule {}
    app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false, bodyParser: false });
    configureHttp(app, { bodyLimitBytes: 1_048_576, logger: createLogger() });
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    hubId = await seedHub(pool);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await database?.drop();
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    testStart = (await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  });

  // Mỗi test (và mỗi vòng của test cuối) dùng IP riêng để khóa theo nguồn (TK-07) không chen vào kết quả của khóa theo tài khoản.
  let currentIp = '192.0.2.1';
  const login = (address: string, password: string) =>
    fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': currentIp },
      body: JSON.stringify({ address, password }),
    });
  const newAccount = async () => (await seedAccount(pool, { hubId })).account;
  const failTimes = async (address: string, times: number) => {
    for (let i = 0; i < times; i += 1) expect((await login(address, WRONG)).status).toBe(401);
  };
  const count = async (sql: string, values: unknown[]): Promise<number> => (await pool.query<{ n: number }>(sql, values)).rows[0]!.n;
  const audits = async (target: string) =>
    (await pool.query<{ action: string; result: string }>('SELECT action, result FROM audit_entry WHERE target = $1 AND at >= $2 ORDER BY at, id', [target, testStart])).rows.map(
      (row) => `${row.action}:${row.result}`,
    );

  it('DSN-1/RZ-12 hai thất bại song song khi bộ đếm đang 4: đúng một lần thành thất bại thứ 5 và tạo đúng một khóa, lần kia nhận 429; đúng hai audit khóa', async () => {
    const { address } = await newAccount();
    await failTimes(address, 4);

    const statuses = (await Promise.all([login(address, WRONG), login(address, WRONG)])).map((response) => response.status).sort();
    expect(statuses).toEqual([401, 429]);
    expect(await count("SELECT count(*)::int AS n FROM login_lock WHERE scope = 'account' AND key = $1", [address])).toBe(1);
    // Lần bị 429 không đếm thêm: đúng 5 dòng login_failure.
    expect(await count('SELECT count(*)::int AS n FROM login_failure WHERE account_key = $1', [address])).toBe(5);
    const trail = await audits(address);
    expect(trail.filter((entry) => entry === 'login:failure')).toHaveLength(5);
    expect(trail.filter((entry) => entry === 'login_locked:locked' || entry === 'login:locked_out').sort()).toEqual(['login:locked_out', 'login_locked:locked']);
  }, TEST_TIMEOUT_MS);

  it('DSN-1/RZ-12 mười thất bại song song từ bộ đếm 0: đúng 5 lần được đếm (thất bại chung), 5 lần còn lại nhận 429, một khóa, không dòng thừa', async () => {
    const { address } = await newAccount();
    const statuses = (await Promise.all(Array.from({ length: 10 }, () => login(address, WRONG)))).map((response) => response.status);
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
    expect(await count("SELECT count(*)::int AS n FROM login_lock WHERE scope = 'account' AND key = $1", [address])).toBe(1);
    expect(await count('SELECT count(*)::int AS n FROM login_failure WHERE account_key = $1', [address])).toBe(5);
    const trail = await audits(address);
    expect(trail.filter((entry) => entry === 'login_locked:locked')).toHaveLength(1);
    expect(trail.filter((entry) => entry === 'login:locked_out')).toHaveLength(5);
  }, TEST_TIMEOUT_MS);

  it('DSN-1/RZ-12 một lần đúng và một lần sai song song khi bộ đếm đang 4 được tuần tự hóa: hoặc sai trước (khóa, đúng nhận 429), hoặc đúng trước (thành công, đặt lại, sai không khóa)', async () => {
    const outcomes = { wrongFirst: 0, rightFirst: 0 };
    for (let round = 0; round < 8; round += 1) {
      currentIp = `192.0.2.${10 + round}`;
      const { address } = await newAccount();
      await failTimes(address, 4);
      const [right, wrong] = await Promise.all([login(address, PASSWORD), login(address, WRONG)]);
      const locks = await count("SELECT count(*)::int AS n FROM login_lock WHERE scope = 'account' AND key = $1", [address]);
      const sessions = await count('SELECT count(*)::int AS n FROM session s JOIN account a ON a.id = s.account_id WHERE a.address = $1', [address]);

      expect(wrong.status, `vòng ${round}: lần sai`).toBe(401);
      if (right.status === 429) {
        // Sai trước: thất bại thứ 5 khóa tài khoản, lần đúng đến sau bị từ chối dù mật khẩu đúng.
        outcomes.wrongFirst += 1;
        expect(locks).toBe(1);
        expect(sessions).toBe(0);
      } else {
        // Đúng trước: phiên mở, bộ đếm đặt lại, lần sai chỉ là lần thất bại thứ nhất của cửa sổ mới, không khóa.
        expect(right.status).toBe(200);
        outcomes.rightFirst += 1;
        expect(locks).toBe(0);
        expect(sessions).toBe(1);
      }
    }
    expect(outcomes.wrongFirst + outcomes.rightFirst).toBe(8);
  }, TEST_TIMEOUT_MS);
});
