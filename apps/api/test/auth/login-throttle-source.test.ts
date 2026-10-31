import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import type { Logger } from 'pino';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../src/accounts/account.repository';
import { AppModule } from '../../src/app.module';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { LOGIN_THROTTLE_LOGGER, LOGIN_THROTTLE_OPTIONS } from '../../src/auth/login-throttle.service';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { parseConfig } from '../../src/common/config/config.loader';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedHub, testAddress } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

// Mỗi test chạy hàng chục request Argon2id; khi cả bộ test chạy song song trên một máy, 5 giây mặc định không đủ.
vi.setConfig({ testTimeout: 120_000 });

const STARTUP_TIMEOUT_MS = 240_000;
const PASSWORD = 'Aa1!aaaa';
const WRONG = 'Sai1!sai';
const BASE_CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n';

interface ThrottleOptions {
  officeSourceKeys: Set<string>;
}

const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

describe('khóa tạm theo nguồn (SPEC-1/R-12, DSN-1/RZ-12)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let app: NestExpressApplication;
  let baseUrl: string;
  let hubId: string;
  let sharedHash: string;
  let options: ThrottleOptions;
  let clock: { now(): Date };
  let logger: Logger;
  let testStart: Date;
  const realNow = () => new Date();
  let serial = 0;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    dir = mkdtempSync(join(tmpdir(), 'throttle-source-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^000[1-4]_/.test(name))) {
      writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
    }
    await runMigrations(pool, { dir });
    writeFileSync(join(dir, 'config.yaml'), BASE_CONFIG);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
    process.env.DATABASE_URL = database.connectionUri;

    @Module({ imports: [AppModule] })
    class RootModule {}
    app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false, bodyParser: false });
    configureHttp(app, { bodyLimitBytes: 1_048_576, logger: createLogger() });
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    options = app.get(LOGIN_THROTTLE_OPTIONS, { strict: false });
    clock = app.get(SESSION_CLOCK, { strict: false });
    logger = app.get(LOGIN_THROTTLE_LOGGER, { strict: false });
    hubId = await seedHub(pool);
    sharedHash = await app.get(PasswordHasher, { strict: false }).hash(PASSWORD);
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

  const original = { now: undefined as undefined | (() => Date), office: new Set<string>() };
  beforeEach(async () => {
    original.now = clock.now;
    original.office = options.officeSourceKeys;
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    testStart = (await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  });
  afterEach(() => {
    clock.now = original.now ?? realNow;
    options.officeSourceKeys = original.office;
    vi.restoreAllMocks();
  });

  const setNow = (clockTime: string): void => {
    const at = T(clockTime);
    clock.now = () => at;
  };
  const login = (address: string, password: string, ip?: string) =>
    fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(ip ? { 'x-forwarded-for': ip } : {}) },
      body: JSON.stringify({ address, password }),
    });
  const shape = async (response: Response) => {
    const body = (await response.json()) as { code: string; message: string; details?: unknown };
    return { status: response.status, code: body.code, message: body.message.replace(/Mã tham chiếu: .+$/, ''), details: body.details };
  };
  // n tài khoản enabled có hub, dùng chung một mã băm (băm một lần cho nhanh): mỗi tài khoản chỉ bị thử vài lần nên không dính khóa theo tài khoản.
  async function newAccounts(count: number): Promise<string[]> {
    const repository = new AccountRepository(pool);
    const addresses: string[] = [];
    for (let i = 0; i < count; i += 1) {
      serial += 1;
      const account = await repository.insert({
        address: testAddress(`src${serial}`),
        displayName: 'Ten',
        role: 'alias',
        state: 'enabled',
        passwordHash: sharedHash,
        hubId,
      });
      addresses.push(account.address);
    }
    return addresses;
  }
  const statuses = async (addresses: string[], password: string, ip: string): Promise<number[]> => {
    const out: number[] = [];
    for (const address of addresses) out.push((await login(address, password, ip)).status);
    return out;
  };
  const audits = async (target: string) =>
    (await pool.query<{ action: string; result: string }>('SELECT action, result FROM audit_entry WHERE target = $1 AND at >= $2 ORDER BY action, result', [target, testStart])).rows.map(
      (row) => `${row.action}:${row.result}`,
    );
  const sourceLock = async (key: string) =>
    (await pool.query<{ locked_at: Date; locked_until: Date }>("SELECT locked_at, locked_until FROM login_lock WHERE scope = 'source' AND key = $1", [key])).rows[0];

  it('SPEC-1/AC-48 sai mật khẩu 19 lần trên 19 tài khoản, lần thứ 20 nhận thất bại chung và khóa IP, tài khoản thứ 21 với mật khẩu đúng nhận 429', async () => {
    const ip = '198.51.100.20';
    const list = await newAccounts(21);
    const warn = vi.spyOn(logger, 'warn');
    expect(await statuses(list.slice(0, 19), WRONG, ip)).toEqual(Array(19).fill(401));
    expect(warn).not.toHaveBeenCalled();
    expect((await login(list[19]!, WRONG, ip)).status).toBe(401);
    expect(await sourceLock(ip)).toBeDefined();
    // Một dòng log cho khóa nguồn, chỉ mang phạm vi và thời gian khóa: không IP, không địa chỉ.
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ scope: 'source' });
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain(ip);
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain(list[19]!);
    const response = await login(list[20]!, PASSWORD, ip);
    expect(response.status).toBe(429);
    expect(await shape(response)).toMatchObject({ code: 'TOO_MANY_ATTEMPTS', details: { lockMinutes: 15 } });
  });

  it('SPEC-1/AC-70 20 lần với địa chỉ của alias và mật khẩu rỗng chỉ đếm theo IP: lần thứ 21 nhận 429; đăng nhập đúng từ IP khác vẫn thành công', async () => {
    const [address] = await newAccounts(1);
    const ip = '198.51.100.70';
    const results: number[] = [];
    for (let i = 0; i < 20; i += 1) results.push((await login(address!, '', ip)).status);
    expect(results).toEqual(Array(20).fill(401));
    expect((await login(address!, '', ip)).status).toBe(429);
    // Bộ đếm tài khoản không tăng: các dòng thất bại không mang account_key.
    expect((await pool.query('SELECT 1 FROM login_failure WHERE account_key IS NOT NULL')).rowCount).toBe(0);
    expect((await pool.query("SELECT 1 FROM login_lock WHERE scope = 'account'")).rowCount).toBe(0);
    expect((await login(address!, PASSWORD, '198.51.100.71')).status).toBe(200);
  });

  it('SPEC-1/AC-71 sai trên 19 tài khoản, đăng nhập đúng tài khoản thứ 20, sai trên tài khoản thứ 21 (lần thứ 20 của IP) nhận thất bại chung, lần sau nhận 429: thành công không xóa bộ đếm IP', async () => {
    const ip = '198.51.100.31';
    const list = await newAccounts(22);
    expect(await statuses(list.slice(0, 19), WRONG, ip)).toEqual(Array(19).fill(401));
    expect((await login(list[19]!, PASSWORD, ip)).status).toBe(200);
    expect((await login(list[20]!, WRONG, ip)).status).toBe(401);
    expect((await login(list[21]!, WRONG, ip)).status).toBe(429);
  });

  it('SPEC-1/AC-75 IP văn phòng khai trong cấu hình: lần thứ 21 tới 100 nhận thất bại chung, lần thứ 101 nhận 429', async () => {
    const ip = '203.0.113.10';
    options.officeSourceKeys = new Set([ip]);
    const list = await newAccounts(101);
    const results = await statuses(list.slice(0, 100), WRONG, ip);
    expect(results.every((status) => status === 401), `trạng thái: ${results.join(',')}`).toBe(true);
    expect((await login(list[100]!, WRONG, ip)).status).toBe(429);
  }, 120_000);

  it('SPEC-1/AC-75 IP không khai là văn phòng vẫn dùng ngưỡng 20 dù cấu hình có IP văn phòng khác', async () => {
    options.officeSourceKeys = new Set(['203.0.113.10']);
    const ip = '203.0.113.11';
    const list = await newAccounts(21);
    await statuses(list.slice(0, 20), WRONG, ip);
    expect((await login(list[20]!, WRONG, ip)).status).toBe(429);
  });

  it('SPEC-1/AC-76 hai client sau cùng proxy tin cậy: 198.51.100.7 sai trên 20 tài khoản bị khóa, 198.51.100.8 không', async () => {
    const list = await newAccounts(22);
    await statuses(list.slice(0, 20), WRONG, '198.51.100.7');
    expect((await login(list[20]!, WRONG, '198.51.100.7')).status).toBe(429);
    expect((await login(list[21]!, WRONG, '198.51.100.8')).status).toBe(401);
  });

  it('SPEC-1/AC-77 IPv6 đếm theo dải /64: hai client cùng /64 mỗi bên 10 lần thì client thứ ba cùng /64 nhận 429, /64 khác thì không', async () => {
    const list = await newAccounts(22);
    await statuses(list.slice(0, 10), WRONG, '2001:db8:1:1::1');
    await statuses(list.slice(10, 20), WRONG, '2001:db8:1:1::2');
    expect((await login(list[20]!, WRONG, '2001:db8:1:1::3')).status).toBe(429);
    expect((await login(list[21]!, WRONG, '2001:db8:1:2::1')).status).toBe(401);
  });

  it('DSN-1/RZ-12 15 thất bại trên tài khoản khác cộng 4 trên A (19 của IP), A đăng nhập đúng, thất bại nữa là lần thứ 20 của IP: thất bại chung rồi khóa', async () => {
    const ip = '198.51.100.40';
    const list = await newAccounts(18);
    const a = list[0]!;
    await statuses(list.slice(1, 16), WRONG, ip);
    for (let i = 0; i < 4; i += 1) expect((await login(a, WRONG, ip)).status).toBe(401);
    expect((await login(a, PASSWORD, ip)).status).toBe(200);
    expect((await login(list[16]!, WRONG, ip)).status).toBe(401);
    expect(await sourceLock(ip)).toBeDefined();
    expect((await login(list[17]!, PASSWORD, ip)).status).toBe(429);
  });

  it('DSN-1/RZ-12 khóa nguồn mở lại đúng lúc locked_until; lần thử trong lúc khóa không đếm và không gia hạn', async () => {
    const ip = '198.51.100.50';
    const list = await newAccounts(23);
    setNow('10:00:00');
    await statuses(list.slice(0, 20), WRONG, ip);
    const before = await sourceLock(ip);
    expect(before).toEqual({ locked_at: T('10:00:00'), locked_until: T('10:15:00') });
    setNow('10:05:00');
    expect((await login(list[20]!, WRONG, ip)).status).toBe(429);
    expect(await sourceLock(ip)).toEqual(before);
    expect((await pool.query('SELECT 1 FROM login_failure WHERE source_key = $1', [ip])).rowCount).toBe(20);
    setNow('10:14:59');
    const almost = await login(list[21]!, PASSWORD, ip);
    expect(almost.status).toBe(429);
    expect(await shape(almost)).toMatchObject({ code: 'TOO_MANY_ATTEMPTS', details: { lockMinutes: 15 } });
    setNow('10:15:00');
    expect((await login(list[22]!, PASSWORD, ip)).status).toBe(200);
  });

  it('SPEC-1/R-12 cửa sổ trượt của nguồn: lần thất bại cách đúng 15 phút ra khỏi cửa sổ nên 19 lần lúc 10:00:00 cộng một lần lúc 10:15:00 không khóa', async () => {
    const ip = '198.51.100.60';
    const list = await newAccounts(20);
    setNow('10:00:00');
    await statuses(list.slice(0, 19), WRONG, ip);
    setNow('10:15:00');
    expect((await login(list[19]!, WRONG, ip)).status).toBe(401);
    expect(await sourceLock(ip)).toBeUndefined();
  });

  it('SPEC-1/R-12 địa chỉ rỗng và mật khẩu rỗng chỉ đếm theo IP (account_key NULL) và nguồn khóa cũng chặn địa chỉ rỗng', async () => {
    const ip = '198.51.100.80';
    for (let i = 0; i < 10; i += 1) expect((await login('', PASSWORD, ip)).status).toBe(401);
    for (let i = 0; i < 10; i += 1) expect((await login('khong-ton-tai@example.invalid', '', ip)).status).toBe(401);
    expect((await pool.query('SELECT 1 FROM login_failure WHERE account_key IS NULL AND source_key = $1', [ip])).rowCount).toBe(20);
    expect((await login('', PASSWORD, ip)).status).toBe(429);
  });

  it('SPEC-1/R-19 lần thất bại tạo khóa nguồn ghi hai bản ghi (thất bại và khóa, target khóa là khóa nguồn); lần thử bị 429 ghi một bản ghi', async () => {
    const ip = '198.51.100.100';
    const list = await newAccounts(21);
    await statuses(list.slice(0, 19), WRONG, ip);
    expect((await login(list[19]!, WRONG, ip)).status).toBe(401);
    expect(await audits(list[19]!)).toEqual(['login:failure']);
    expect(await audits(ip)).toEqual(['login_locked:locked']);
    expect((await login(list[20]!, WRONG, ip)).status).toBe(429);
    expect(await audits(list[20]!)).toEqual(['login:locked_out']);
    expect(await audits(ip)).toEqual(['login_locked:locked']);
  });

  it('SPEC-1/R-19 một lần thất bại vừa là lần thứ 5 của tài khoản vừa là lần thứ 20 của IP tạo cả hai khóa: ba bản ghi (thất bại, khóa tài khoản, khóa nguồn)', async () => {
    const ip = '198.51.100.101';
    const list = await newAccounts(17);
    const a = list[0]!;
    await statuses(list.slice(1, 16), WRONG, ip);
    for (let i = 0; i < 4; i += 1) expect((await login(a, WRONG, ip)).status).toBe(401);
    expect((await login(a, WRONG, ip)).status).toBe(401);
    expect(await audits(a)).toEqual([...Array(5).fill('login:failure'), 'login_locked:locked'].sort());
    expect(await audits(ip)).toEqual(['login_locked:locked']);
    expect(await sourceLock(ip)).toBeDefined();
    expect((await pool.query("SELECT 1 FROM login_lock WHERE scope = 'account' AND key = $1", [a])).rowCount).toBe(1);
  });

  it('SPEC-1/R-12 IPv6 văn phòng khớp theo /64: client khác cùng /64 với IP văn phòng cũng dùng ngưỡng 100, /64 khác vẫn 20', async () => {
    options.officeSourceKeys = new Set(['2001:db8:1:1::/64']);
    const list = await newAccounts(42);
    const results = await statuses(list.slice(0, 21), WRONG, '2001:db8:1:1::9');
    expect(results.every((status) => status === 401)).toBe(true);
    await statuses(list.slice(21, 41), WRONG, '2001:db8:1:2::9');
    expect((await login(list[41]!, WRONG, '2001:db8:1:2::9')).status).toBe(429);
  });

  it('SPEC-1/R-12 khóa nguồn và khóa tài khoản độc lập: IP khác vẫn đăng nhập được tài khoản của IP bị khóa, và ngược lại', async () => {
    const list = await newAccounts(22);
    await statuses(list.slice(0, 20), WRONG, '198.51.100.90');
    expect((await login(list[20]!, PASSWORD, '198.51.100.91')).status).toBe(200);
    expect((await login(list[0]!, PASSWORD, '198.51.100.90')).status).toBe(429);
    expect((await login(list[0]!, PASSWORD, '198.51.100.92')).status).toBe(200);
  });

  it('DSN-1/DM-11 khóa login.office_ips đọc được, mặc định rỗng, chỉ nhận IP hợp lệ', () => {
    expect(parseConfig(BASE_CONFIG).login).toMatchObject({ office_ips: [] });
    expect(parseConfig(`${BASE_CONFIG}login:\n  office_ips:\n    - 203.0.113.10\n    - "2001:db8:1:1::1"\n`).login.office_ips).toEqual(['203.0.113.10', '2001:db8:1:1::1']);
    expect(() => parseConfig(`${BASE_CONFIG}login:\n  office_ips:\n    - khong-phai-ip\n`)).toThrow(/office_ips/);
  });
});
