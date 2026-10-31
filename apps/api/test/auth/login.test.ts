import 'reflect-metadata';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { AccountRepository } from '../../src/accounts/account.repository';
import { hubUsability } from '../../src/accounts/hub-usability';
import { GENERIC_LOGIN_FAILURE_CODE } from '../../src/auth/auth.messages';
import { PasswordHasher } from '../../src/auth/password-hasher';
import { SESSION_COOKIE } from '../../src/auth/session-cookie';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { getSession } from '../../src/common/guards/session.guard';
import { createLogger } from '../../src/common/logging/logger';
import { withTransaction } from '../../src/db/transaction';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedAccount, seedHub, testAddress } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 180_000;
const PASSWORD = 'Aa1!aaaa';
const CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n';

// Route thử cần phiên: chứng minh cookie do đăng nhập cấp thật sự mở được phiên qua SessionGuard của AppModule.
@Controller('probe')
class WhoAmIController {
  @Get('whoami')
  whoami(@Req() request: object) {
    return getSession(request);
  }
}

@Module({ controllers: [WhoAmIController] })
class ProbeModule {}

describe('đăng nhập, lõi (DSN-1/API-01, DSN-1/RZ-01, DSN-1/RZ-02, DSN-1/RZ-21)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let app: NestExpressApplication;
  let baseUrl: string;
  let accounts: AccountRepository;
  let hasher: PasswordHasher;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    // Migration 0004 cần hai role DB có sẵn trước (runbook tạo NOLOGIN): tạo như vậy trong database thử.
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    dir = mkdtempSync(join(tmpdir(), 'login-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^(000[1-4]|0009)_/.test(name))) {
      writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
    }
    await runMigrations(pool, { dir });

    writeFileSync(join(dir, 'config.yaml'), CONFIG);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
    process.env.DATABASE_URL = database.connectionUri;

    @Module({ imports: [AppModule, ProbeModule] })
    class RootModule {}
    app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false, bodyParser: false });
    configureHttp(app, { bodyLimitBytes: 1_048_576, logger: createLogger() });
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    accounts = new AccountRepository(pool);
    hasher = app.get(PasswordHasher, { strict: false });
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

  // audit_entry và security_history chỉ thêm (trigger chặn xóa trực tiếp; xóa tài khoản kéo theo lịch sử qua cascade): audit được lọc theo mốc của test.
  let testStart: Date;
  beforeEach(async () => {
    await pool.query('DELETE FROM session');
    // Bảng khóa tạm của TK-06 và TK-07: mỗi test bắt đầu không dính lần thất bại của test trước (cùng IP 127.0.0.1).
    for (const table of ['login_failure', 'login_lock', 'login_account_reset']) await pool.query(`DELETE FROM ${table}`);
    await pool.query('DELETE FROM account');
    await pool.query('DELETE FROM hub');
    testStart = (await pool.query<{ now: Date }>('SELECT clock_timestamp() AS now')).rows[0]!.now;
  });

  const login = (body: unknown) =>
    fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const sessionCount = async (): Promise<number> => Number((await pool.query('SELECT count(*) FROM session')).rows[0].count);
  const auditRows = async () =>
    (await pool.query<{ actor: string; target: string; source_ip: string | null; action: string; result: string }>(
      "SELECT actor, target, host(source_ip) AS source_ip, action, result FROM audit_entry WHERE action = 'login' AND at >= $1 ORDER BY at, id",
      [testStart],
    )).rows;
  // Thân lỗi chuẩn { code, message, referenceId }: reference ID khác nhau mỗi lần, cả trong message.
  const failureShape = async (response: Response) => {
    const body = (await response.json()) as { code: string; message: string; details?: unknown };
    return { status: response.status, code: body.code, message: body.message.replace(/Mã tham chiếu: .+$/, ''), details: body.details };
  };

  it('SPEC-1/AC-01 alias enabled, hub enabled: đăng nhập với địa chỉ có khoảng trắng và hoa thường mở phiên, trang có tên hiển thị', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { displayName: 'Nguyen Van A', hubId });

    const response = await login({ address: ` ${account.address.toUpperCase()} `, password: PASSWORD });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ role: 'alias', displayName: 'Nguyen Van A', mustChangePassword: false, resetNotices: [] });

    const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0]!;
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=[A-Za-z0-9_-]{43}$`));
    expect(await sessionCount()).toBe(1);
    // Cookie mở được phiên thật qua SessionGuard: route thử trả đúng tài khoản và vai trò.
    const me = await fetch(`${baseUrl}/probe/whoami`, { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ accountId: account.id, role: 'alias', mustChangePassword: false });
  });

  it('SPEC-1/AC-02 admin enabled đăng nhập đúng mật khẩu: phiên mở, vai trò admin (không cần hub)', async () => {
    const { account } = await seedAccount(pool, { role: 'admin', displayName: 'Quan Tri', hubId: null });
    const response = await login({ address: account.address, password: PASSWORD });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ role: 'admin', displayName: 'Quan Tri', mustChangePassword: false });
    expect(await sessionCount()).toBe(1);
  });

  it('SPEC-1/AC-03 địa chỉ không tồn tại và mật khẩu sai nhận cùng mã và cùng thông báo', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });

    const unknown = await login({ address: testAddress('nobody'), password: 'bat-ky-mat-khau' });
    const wrong = await login({ address: account.address, password: 'Sai1!sai' });
    expect(unknown.status).toBe(401);
    expect(await failureShape(unknown)).toEqual(await failureShape(wrong));
    expect((await failureShape(await login({ address: testAddress('nobody2'), password: 'x' }))).code).toBe(GENERIC_LOGIN_FAILURE_CODE);
  });

  it('SPEC-1/AC-05 mật khẩu sai không mở phiên nào và không đặt cookie', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    for (const password of ['Sai1!sai', PASSWORD.toLowerCase(), `${PASSWORD} `, '']) {
      const response = await login({ address: account.address, password });
      expect(response.status, JSON.stringify(password)).toBe(401);
      expect(response.headers.get('set-cookie')).toBeNull();
    }
    expect(await sessionCount()).toBe(0);
  });

  it('SPEC-1/AC-52 alias bị tắt (và setup_incomplete, cleanup_pending): mật khẩu đúng và sai cùng mã, cùng thông báo, không phiên', async () => {
    const hubId = await seedHub(pool);
    for (const state of ['disabled', 'setup_incomplete', 'cleanup_pending'] as const) {
      const { account } = await seedAccount(pool, { state, hubId });
      const right = await login({ address: account.address, password: PASSWORD });
      const wrong = await login({ address: account.address, password: 'Sai1!sai' });
      expect(right.status, state).toBe(401);
      expect(await failureShape(right), state).toEqual(await failureShape(wrong));
      expect(right.headers.get('set-cookie')).toBeNull();
    }
    expect(await sessionCount()).toBe(0);
  });

  it('SPEC-1/AC-59 mật khẩu đổi sau khi verify xong và trước khi tạo phiên: không có phiên nào cho lần đăng nhập đó', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { password: 'Old1234!', hubId });
    const original = hasher.verify.bind(hasher);
    let changed = false;
    // Móc vào giữa verify và mở phiên: admin đặt mật khẩu tạm (setPassword tăng password_version) ngay khi verify trả đúng.
    hasher.verify = async (hash, password) => {
      const ok = await original(hash, password);
      if (ok && !changed) {
        changed = true;
        await withTransaction(pool, async (tx) => void (await accounts.setPassword(tx, account.id, await hasher.hash('Temp5678!'), true)));
      }
      return ok;
    };
    try {
      const response = await login({ address: account.address, password: 'Old1234!' });
      expect(changed).toBe(true);
      expect(response.status).toBe(401);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(await sessionCount()).toBe(0);
      expect((await auditRows()).map((row) => row.result)).toEqual(['failure']);
      // Mật khẩu mới vẫn đăng nhập được: lần thất bại kia không làm hỏng tài khoản.
      expect((await login({ address: account.address, password: 'Temp5678!' })).status).toBe(200);
    } finally {
      hasher.verify = original;
    }
  });

  it('DSN-1/RZ-01 địa chỉ hoặc mật khẩu rỗng hay thiếu trả cùng thất bại chung (401), không phải 400', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    const shapes = [];
    for (const body of [{ address: '', password: PASSWORD }, { address: '   ', password: PASSWORD }, { address: account.address, password: '' }, {}, { address: account.address }]) {
      const response = await login(body);
      expect(response.status, JSON.stringify(body)).toBe(401);
      shapes.push(await failureShape(response));
    }
    expect(new Set(shapes.map((shape) => JSON.stringify(shape))).size).toBe(1);
    expect(await sessionCount()).toBe(0);
  });

  it('DSN-1/RZ-01 trường thừa (role, isAdmin) bị từ chối 400 và không mở phiên', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    const response = await login({ address: account.address, password: PASSWORD, role: 'admin' });
    expect(response.status).toBe(400);
    expect(await sessionCount()).toBe(0);
  });

  it('SPEC-1/R-08 alias không có hub dùng được không mở phiên: chưa gán hoặc hub tắt là 403, hub mang dấu là 503 (chi tiết ở login-hub-unusable.test.ts)', async () => {
    const disabledHub = await seedHub(pool, { state: 'disabled' });
    const unreachableHub = await seedHub(pool, { unreachable_since: new Date() });
    const expected: [string | null, number][] = [[null, 403], [disabledHub, 403], [unreachableHub, 503]];
    for (const [hubId, status] of expected) {
      const { account } = await seedAccount(pool, { hubId });
      expect((await login({ address: account.address, password: PASSWORD })).status).toBe(status);
    }
    expect(await sessionCount()).toBe(0);
  });

  it('DSN-1/RZ-08 hubUsability: dùng được khi có hub enabled không mang dấu (admin không cần hub', () => {
    const enabled = { state: 'enabled', unreachableSince: null } as const;
    expect(hubUsability({ role: 'alias', hubId: 'h' }, enabled)).toBe('usable');
    expect(hubUsability({ role: 'alias', hubId: null }, null)).toBe('no_hub');
    expect(hubUsability({ role: 'alias', hubId: 'h' }, null)).toBe('no_hub');
    expect(hubUsability({ role: 'alias', hubId: 'h' }, { state: 'disabled', unreachableSince: null })).toBe('no_hub');
    expect(hubUsability({ role: 'alias', hubId: 'h' }, { state: 'enabled', unreachableSince: new Date() })).toBe('unreachable');
    expect(hubUsability({ role: 'admin', hubId: null }, null)).toBe('usable');
  });

  it('DSN-1/RZ-08 hub đang retiring (còn alias trên nó) vẫn dùng được: đăng nhập thành công', async () => {
    const hubId = await seedHub(pool, { retiring: true });
    const { account } = await seedAccount(pool, { hubId });
    expect((await login({ address: account.address, password: PASSWORD })).status).toBe(200);
    expect(await sessionCount()).toBe(1);
  });

  // Móc vào giữa verify và mở phiên (như SPEC-1/AC-59): `change` chạy ngay khi verify trả đúng.
  async function afterVerify(change: () => Promise<void>, run: () => Promise<void>): Promise<void> {
    const original = hasher.verify.bind(hasher);
    hasher.verify = async (hash, password) => {
      const ok = await original(hash, password);
      if (ok) await change();
      return ok;
    };
    try {
      await run();
    } finally {
      hasher.verify = original;
    }
  }

  it('SPEC-1/R-21 tài khoản bị tắt sau khi verify xong và trước khi mở phiên: không có phiên (kiểm lại state dưới khóa dòng)', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    await afterVerify(
      async () => void (await pool.query("UPDATE account SET state = 'disabled' WHERE id = $1", [account.id])),
      async () => {
        const response = await login({ address: account.address, password: PASSWORD });
        expect(response.status).toBe(401);
        expect(response.headers.get('set-cookie')).toBeNull();
      },
    );
    expect(await sessionCount()).toBe(0);
  });

  it('SPEC-1/R-21 tài khoản bị xóa sau khi verify xong và trước khi mở phiên: 401, không phiên, không lỗi 500', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    await afterVerify(
      async () => void (await pool.query('DELETE FROM account WHERE id = $1', [account.id])),
      async () => expect((await login({ address: account.address, password: PASSWORD })).status).toBe(401),
    );
    expect(await sessionCount()).toBe(0);
  });

  it('DSN-1/RZ-02 địa chỉ chứa ký tự NUL (PostgreSQL không nhận) vẫn là thất bại chung 401 và đúng một bản ghi audit, không phải 500', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    const reference = await failureShape(await login({ address: account.address, password: 'Sai1!sai' }));
    for (const address of ['a\u0000b@example.invalid', `${account.address}\u0000`, '\u0000']) {
      const response = await login({ address, password: PASSWORD });
      expect(response.status, JSON.stringify(address)).toBe(401);
      expect(await failureShape(response)).toEqual(reference);
    }
    const nul = (await auditRows()).filter((row) => row.target === '(không hợp lệ)');
    expect(nul).toHaveLength(3);
    expect(await sessionCount()).toBe(0);
  });

  it('DSN-1/RZ-01 phản hồi thành công mang mustChangePassword; không có mật khẩu hay mã băm ở bất kỳ đâu', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId, mustChangePassword: true });
    const response = await login({ address: account.address, password: PASSWORD });
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ mustChangePassword: true });
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual(['displayName', 'mustChangePassword', 'resetNotices', 'role']);
    const hash = (await pool.query<{ password_hash: string }>('SELECT password_hash FROM account WHERE id = $1', [account.id])).rows[0]!.password_hash;
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toContain(hash);
  });

  it('SPEC-1/R-19 mỗi lần đăng nhập đúng một bản ghi audit và (khi thành công) một dòng lịch sử bảo mật', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    await login({ address: account.address, password: PASSWORD });
    await login({ address: ` ${account.address.toUpperCase()}`, password: 'Sai1!sai' });
    await login({ address: testAddress('nobody'), password: 'x' });

    const rows = await auditRows();
    expect(rows.map((row) => [row.actor, row.target, row.result])).toEqual([
      [account.address, account.address, 'success'],
      [account.address, account.address, 'failure'],
      [testAddress('nobody'), testAddress('nobody'), 'failure'],
    ]);
    expect(rows.every((row) => row.source_ip === '127.0.0.1')).toBe(true);
    const history = (await pool.query<{ kind: string; actor: string }>('SELECT kind, actor FROM security_history WHERE account_id = $1', [account.id])).rows;
    expect(history).toEqual([{ kind: 'login', actor: account.address }]);
    // Không bản ghi nào chứa mật khẩu.
    expect(JSON.stringify(rows)).not.toContain('Sai1');
  });

  it('DSN-1/RZ-20 băm bcrypt của app cũ đăng nhập được và được băm lại Argon2id, password_version giữ nguyên', async () => {
    const hubId = await seedHub(pool);
    const legacy = await accounts.insert({
      address: testAddress('legacy'),
      displayName: 'Cu',
      role: 'alias',
      state: 'enabled',
      passwordHash: bcrypt.hashSync(PASSWORD, 4),
      hubId,
    });
    expect((await login({ address: legacy.address, password: PASSWORD })).status).toBe(200);
    const row = (await pool.query<{ password_hash: string; password_version: string }>('SELECT password_hash, password_version FROM account WHERE id = $1', [legacy.id])).rows[0]!;
    expect(row.password_hash.startsWith('$argon2id$')).toBe(true);
    expect(row.password_version).toBe(legacy.passwordVersion);
    // Mật khẩu vẫn đúng sau khi băm lại.
    expect((await login({ address: legacy.address, password: PASSWORD })).status).toBe(200);
    expect((await login({ address: legacy.address, password: 'Sai1!sai' })).status).toBe(401);
  });

  it('DSN-1/RZ-21 hai lần đăng nhập đúng song song mở hai phiên riêng, mỗi lần một bản ghi audit và lịch sử', async () => {
    const hubId = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId });
    const [a, b] = await Promise.all([login({ address: account.address, password: PASSWORD }), login({ address: account.address, password: PASSWORD })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(await sessionCount()).toBe(2);
    expect((await auditRows()).map((row) => row.result)).toEqual(['success', 'success']);
  });
});
