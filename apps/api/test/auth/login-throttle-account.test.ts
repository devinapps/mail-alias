import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import type { Logger } from 'pino';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../src/app.module';
import { AccountRepository } from '../../src/accounts/account.repository';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { PG_POOL } from '../../src/db/db.module';
import { LOGIN_THROTTLE_LOGGER, LOGIN_THROTTLE_OPTIONS } from '../../src/auth/login-throttle.service';
import { SESSION_CLOCK } from '../../src/auth/session.service';
import { parseConfig } from '../../src/common/config/config.loader';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { createLogger } from '../../src/common/logging/logger';
import { withTransaction } from '../../src/db/transaction';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

// Mỗi test chạy hàng chục request Argon2id; khi cả bộ test chạy song song trên một máy, 5 giây mặc định không đủ.
vi.setConfig({ testTimeout: 120_000 });

const STARTUP_TIMEOUT_MS = 180_000;
const PASSWORD = 'Aa1!aaaa';
const WRONG = 'Sai1!sai';
const BASE_CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n';

interface ThrottleOptions {
  accountThreshold: number;
  windowSeconds: number;
  lockSeconds: number;
}

// Mốc ngày cố định, giờ phút giây ghi như trong AC.
const T = (clock: string): Date => new Date(`2026-03-10T${clock}.000Z`);

describe('khóa tạm theo tài khoản (SPEC-1/R-12, DSN-1/RZ-12, DSN-1/DM-11)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let app: NestExpressApplication;
  let baseUrl: string;
  let hubId: string;
  let options: ThrottleOptions;
  let logger: Logger;
  let clock: { now(): Date };
  let hasher: PasswordHasher;
  let appPool: Pool;
  const realNow = () => new Date();
  let testStart: Date;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    dir = mkdtempSync(join(tmpdir(), 'throttle-'));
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
    logger = app.get(LOGIN_THROTTLE_LOGGER, { strict: false });
    clock = app.get(SESSION_CLOCK, { strict: false });
    hasher = app.get(PasswordHasher, { strict: false });
    appPool = app.get(PG_POOL, { strict: false });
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

  const original = { now: undefined as undefined | (() => Date), lockSeconds: 0 };
  beforeEach(async () => {
    original.now = clock.now;
    original.lockSeconds = options.lockSeconds;
    for (const table of ['login_failure', 'login_lock', 'login_account_reset', 'session']) await pool.query(`DELETE FROM ${table}`);
    testStart = (await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  });
  afterEach(() => {
    clock.now = original.now ?? realNow;
    options.lockSeconds = original.lockSeconds;
    vi.restoreAllMocks();
  });

  const setNow = (clockTime: string): void => {
    const at = T(clockTime);
    clock.now = () => at;
  };
  const login = (address: string, password: string) =>
    fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password }) });
  const shape = async (response: Response) => {
    const body = (await response.json()) as { code: string; message: string; details?: unknown };
    return { status: response.status, code: body.code, message: body.message.replace(/Mã tham chiếu: .+$/, ''), details: body.details };
  };
  const newAccount = async (fields: Parameters<typeof seedAccount>[1] = {}) => (await seedAccount(pool, { hubId, ...fields })).account;
  // Một lượt đăng nhập ở thời điểm `clockTime`; trả trạng thái HTTP.
  const attempt = async (clockTime: string, address: string, password: string): Promise<number> => {
    setNow(clockTime);
    return (await login(address, password)).status;
  };
  const audits = async (target: string) =>
    (await pool.query<{ action: string; result: string }>('SELECT action, result FROM audit_entry WHERE target = $1 AND at >= $2 ORDER BY at, id', [target, testStart])).rows.map(
      (row) => `${row.action}:${row.result}`,
    );
  const lockRow = async (key: string) =>
    (await pool.query<{ locked_at: Date; locked_until: Date }>("SELECT locked_at, locked_until FROM login_lock WHERE scope = 'account' AND key = $1", [key])).rows[0];

  it('SPEC-1/AC-21 sai 4 lần, đăng nhập đúng, sai thêm 4 lần, đăng nhập đúng nữa: cả hai lần đúng thành công (lần đúng đầu đặt lại bộ đếm)', async () => {
    const { address } = await newAccount();
    for (const second of ['10:00:00', '10:00:10', '10:00:20', '10:00:30']) expect(await attempt(second, address, WRONG)).toBe(401);
    expect(await attempt('10:01:00', address, PASSWORD)).toBe(200);
    for (const second of ['10:02:00', '10:02:10', '10:02:20', '10:02:30']) expect(await attempt(second, address, WRONG)).toBe(401);
    expect(await attempt('10:03:00', address, PASSWORD)).toBe(200);
    expect(await lockRow(address)).toBeUndefined();
  });

  it('SPEC-1/AC-22 sai 5 lần trong 15 phút rồi đăng nhập đúng ngay: lần đúng bị từ chối do khóa, một dòng log ghi lần khóa', async () => {
    const { address } = await newAccount();
    const warn = vi.spyOn(logger, 'warn');
    for (const second of ['10:00:00', '10:00:01', '10:00:02', '10:00:03', '10:00:04']) expect(await attempt(second, address, WRONG)).toBe(401);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls[0])).not.toContain(address);
    expect(await attempt('10:00:05', address, PASSWORD)).toBe(429);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('SPEC-1/AC-23 khóa lúc 10:00:00: đăng nhập đúng lúc 10:14:59 bị 429, lúc 10:15:00 thành công', async () => {
    const { address } = await newAccount();
    for (let i = 0; i < 5; i += 1) await attempt('10:00:00', address, WRONG);
    expect(await attempt('10:14:59', address, PASSWORD)).toBe(429);
    expect(await attempt('10:15:00', address, PASSWORD)).toBe(200);
  });

  it('SPEC-1/AC-46 phản hồi 429 mang thời gian khóa đang áp dụng (mã và số phút: 15 mặc định, rồi 30 khi cấu hình đổi); câu chữ hiển thị do client dựng nên chưa kiểm ở đây', async () => {
    const first = await newAccount();
    for (let i = 0; i < 5; i += 1) await attempt('10:00:00', first.address, WRONG);
    const response = await login(first.address, PASSWORD);
    expect(response.status).toBe(429);
    const defaultShape = await shape(response);
    expect(defaultShape).toMatchObject({ code: 'TOO_MANY_ATTEMPTS', details: { lockMinutes: 15 } });

    options.lockSeconds = 30 * 60;
    const second = await newAccount();
    for (let i = 0; i < 5; i += 1) await attempt('11:00:00', second.address, WRONG);
    expect(await shape(await login(second.address, PASSWORD))).toMatchObject({ status: 429, code: 'TOO_MANY_ATTEMPTS', details: { lockMinutes: 30 } });
    // Khóa đã đặt giữ nguyên thời gian của nó khi cấu hình đổi sau đó.
    setNow('10:00:30');
    expect(await shape(await login(first.address, PASSWORD))).toMatchObject({ details: { lockMinutes: 15 } });
  });

  it('SPEC-1/AC-47 lần sai lúc 10:00, 10:05, 10:10, 10:14 rồi sai lúc 10:16: không khóa (cửa sổ 10:01 tới 10:16 có 4 lần); đúng lúc 10:16:30 thành công', async () => {
    const { address } = await newAccount();
    for (const minute of ['10:00:00', '10:05:00', '10:10:00', '10:14:00']) expect(await attempt(minute, address, WRONG)).toBe(401);
    expect(await attempt('10:16:00', address, WRONG)).toBe(401);
    expect(await lockRow(address)).toBeUndefined();
    expect(await attempt('10:16:30', address, PASSWORD)).toBe(200);
  });

  it('SPEC-1/AC-67 sai lúc 10:00:00, 10:01, 10:02, 10:03 rồi sai lúc 10:15:00: lần 10:00:00 cách đúng 15 phút ra khỏi cửa sổ nên không khóa; đúng lúc 10:15:01 thành công', async () => {
    const { address } = await newAccount();
    for (const minute of ['10:00:00', '10:01:00', '10:02:00', '10:03:00']) await attempt(minute, address, WRONG);
    expect(await attempt('10:15:00', address, WRONG)).toBe(401);
    expect(await lockRow(address)).toBeUndefined();
    expect(await attempt('10:15:01', address, PASSWORD)).toBe(200);
  });

  it('SPEC-1/AC-49 địa chỉ không tồn tại bị đếm theo chuỗi đã chuẩn hóa: sai 5 lần rồi thử nữa nhận 429 giống hệt tài khoản có thật bị khóa', async () => {
    const ghost = testAddress('ghost');
    for (const second of ['10:00:00', '10:00:01', '10:00:02', '10:00:03', '10:00:04']) {
      expect(await attempt(second, ` ${ghost.toUpperCase()} `, WRONG)).toBe(401);
    }
    const real = await newAccount();
    for (let i = 0; i < 5; i += 1) await attempt('10:00:00', real.address, WRONG);
    setNow('10:00:05');
    const ghostShape = await shape(await login(ghost, WRONG));
    const realShape = await shape(await login(real.address, WRONG));
    expect(ghostShape.status).toBe(429);
    expect(ghostShape).toEqual(realShape);
  });

  it('SPEC-1/AC-56 khóa lúc 10:00:00: sai lúc 10:05 nhận 429 và không gia hạn; khóa vẫn mở lại lúc 10:15:00', async () => {
    const { address } = await newAccount();
    for (let i = 0; i < 5; i += 1) await attempt('10:00:00', address, WRONG);
    const before = await lockRow(address);
    expect(await attempt('10:05:00', address, WRONG)).toBe(429);
    expect(await lockRow(address)).toEqual(before);
    expect((await pool.query("SELECT 1 FROM login_failure WHERE account_key = $1 AND at = $2", [address, T('10:05:00')])).rowCount).toBe(0);
    expect(await attempt('10:15:00', address, PASSWORD)).toBe(200);
  });

  it('SPEC-1/AC-68 lần thứ 5 là thất bại chung và tạo hai bản ghi audit (thất bại và khóa); lần thứ 6 nhận 429 và tạo một bản ghi audit', async () => {
    const { address } = await newAccount();
    for (const second of ['10:00:00', '10:00:01', '10:00:02', '10:00:03']) await attempt(second, address, WRONG);
    expect(await audits(address)).toEqual(Array(4).fill('login:failure'));

    expect(await attempt('10:00:04', address, WRONG)).toBe(401);
    // Hai bản ghi của lần thứ 5 cùng giao dịch (cùng `at`, id là uuid ngẫu nhiên) nên so theo tập hợp, không theo thứ tự.
    expect([...(await audits(address))].sort()).toEqual([...Array(5).fill('login:failure'), 'login_locked:locked'].sort());

    expect(await attempt('10:00:05', address, WRONG)).toBe(429);
    const sixth = await audits(address);
    expect([...sixth].sort()).toEqual([...Array(5).fill('login:failure'), 'login_locked:locked', 'login:locked_out'].sort());
    expect(sixth.at(-1)).toBe('login:locked_out');
  });

  it('SPEC-1/AC-69 alias bị tắt, mật khẩu đúng: 5 lần nhận thất bại chung, lần thứ 6 nhận 429', async () => {
    const { address } = await newAccount({ state: 'disabled' });
    const statuses = [];
    for (let i = 0; i < 6; i += 1) statuses.push(await attempt(`10:00:0${i}`, address, PASSWORD));
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('SPEC-1/AC-74 địa chỉ không tồn tại: bản ghi audit có target là địa chỉ đã chuẩn hóa', async () => {
    const ghost = testAddress('ghost');
    setNow('10:00:00');
    await login(` ${ghost.toUpperCase()} `, 'mat-khau-bat-ky');
    expect(await audits(ghost)).toEqual(['login:failure']);
  });

  it('DSN-1/RZ-12 đăng nhập thành công chỉ UPSERT login_account_reset, không xóa hay sửa dòng login_failure nào', async () => {
    const { address } = await newAccount();
    for (const second of ['10:00:00', '10:00:10', '10:00:20']) await attempt(second, address, WRONG);
    const before = (await pool.query('SELECT id, at FROM login_failure WHERE account_key = $1 ORDER BY at', [address])).rows;
    expect(await attempt('10:01:00', address, PASSWORD)).toBe(200);
    expect((await pool.query('SELECT id, at FROM login_failure WHERE account_key = $1 ORDER BY at', [address])).rows).toEqual(before);
    const reset = await pool.query<{ reset_at: Date }>('SELECT reset_at FROM login_account_reset WHERE account_key = $1', [address]);
    expect(reset.rows).toEqual([{ reset_at: T('10:01:00') }]);
  });

  it('DSN-1/RZ-12 lần thất bại ghi at = mốc của lượt thử; lần bị khóa không ghi login_failure; khóa đặt đúng locked_at và locked_until', async () => {
    const { address } = await newAccount();
    for (const second of ['10:00:00', '10:00:01', '10:00:02', '10:00:03', '10:00:04']) await attempt(second, address, WRONG);
    expect((await pool.query('SELECT count(*)::int AS n FROM login_failure WHERE account_key = $1', [address])).rows[0].n).toBe(5);
    expect(await lockRow(address)).toEqual({ locked_at: T('10:00:04'), locked_until: T('10:15:04') });
    await attempt('10:00:05', address, WRONG);
    expect((await pool.query('SELECT count(*)::int AS n FROM login_failure WHERE account_key = $1', [address])).rows[0].n).toBe(5);
  });

  it('DSN-1/RZ-12 khóa của một tài khoản không ảnh hưởng tài khoản khác', async () => {
    const locked = await newAccount();
    const other = await newAccount();
    for (let i = 0; i < 5; i += 1) await attempt('10:00:00', locked.address, WRONG);
    expect(await attempt('10:00:01', locked.address, PASSWORD)).toBe(429);
    expect(await attempt('10:00:01', other.address, PASSWORD)).toBe(200);
  });

  it('SPEC-1/R-12 mật khẩu rỗng trên tài khoản đang bị khóa cũng nhận 429 (bảng R-01: khóa đứng đầu), không đếm thêm và không lộ gì so với tài khoản không tồn tại', async () => {
    const locked = await newAccount();
    for (let i = 0; i < 5; i += 1) await attempt('10:00:00', locked.address, WRONG);
    setNow('10:00:30');
    const lockedShape = await shape(await login(locked.address, ''));
    expect(lockedShape).toMatchObject({ status: 429, code: 'TOO_MANY_ATTEMPTS', details: { lockMinutes: 15 } });
    // Tài khoản không bị khóa: mật khẩu rỗng vẫn là thất bại chung và không được đếm theo tài khoản (chỉ đếm theo nguồn, TK-07).
    const free = await newAccount();
    expect((await login(free.address, '')).status).toBe(401);
    expect((await pool.query('SELECT 1 FROM login_failure WHERE account_key = $1', [free.address])).rowCount).toBe(0);
    // Địa chỉ rỗng hay chỉ có khoảng trắng không phải tài khoản nào: không bị chặn bởi khóa của ai.
    expect((await login('', PASSWORD)).status).toBe(401);
  });

  it('SPEC-1/R-12 tài khoản đang khóa: request đúng mật khẩu không tốn thêm truy vấn hub hay băm lại nào so với request sai (không có oracle thời gian)', async () => {
    const accounts = new AccountRepository(pool);
    const legacy = await accounts.insert({ address: testAddress('legacy'), displayName: 'Cu', role: 'alias', state: 'enabled', passwordHash: bcrypt.hashSync(PASSWORD, 4), hubId });
    for (let i = 0; i < 5; i += 1) await attempt('10:00:00', legacy.address, WRONG);

    const hash = vi.spyOn(hasher, 'hash');
    const queries: string[] = [];
    const query = appPool.query.bind(appPool) as (...args: unknown[]) => Promise<unknown>;
    vi.spyOn(appPool, 'query').mockImplementation(((text: unknown, ...rest: unknown[]) => {
      queries.push(typeof text === 'string' ? text : '');
      return query(text, ...rest);
    }) as never);
    setNow('10:00:30');
    expect((await login(legacy.address, PASSWORD)).status).toBe(429);
    expect(hash).not.toHaveBeenCalled();
    expect(queries.filter((text) => /FROM hub/i.test(text))).toEqual([]);
  });

  it('SPEC-1/R-21 mật khẩu đổi sau khi verify xong và trước khi mở phiên được đếm như một lần thất bại', async () => {
    const accounts = new AccountRepository(pool);
    const { address, id } = await newAccount();
    const original = hasher.verify.bind(hasher);
    hasher.verify = async (hash, password) => {
      const ok = await original(hash, password);
      if (ok) await withTransaction(pool, async (tx) => void (await accounts.setPassword(tx, id, await hasher.hash('Temp5678!'), false)));
      return ok;
    };
    try {
      setNow('10:00:00');
      expect((await login(address, PASSWORD)).status).toBe(401);
    } finally {
      hasher.verify = original;
    }
    expect((await pool.query('SELECT 1 FROM login_failure WHERE account_key = $1', [address])).rowCount).toBe(1);
  });

  it('DSN-1/DM-11 bốn tham số login.* có mặc định 5, 20, 15 phút, 15 phút; cấu hình được; khóa lạ trong login bị từ chối', () => {
    expect(parseConfig(BASE_CONFIG).login).toEqual({ account_threshold: 5, source_threshold: 20, window: 900, lock_duration: 900, office_ips: [] });
    const custom = parseConfig(`${BASE_CONFIG}login:\n  account_threshold: 3\n  source_threshold: 50\n  window: 10m\n  lock_duration: 30m\n`);
    expect(custom.login).toEqual({ account_threshold: 3, source_threshold: 50, window: 600, lock_duration: 1800, office_ips: [] });
    expect(() => parseConfig(`${BASE_CONFIG}login:\n  lock_durations: 30m\n`)).toThrow(/lock_durations/);
  });
});
