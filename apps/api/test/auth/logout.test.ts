import 'reflect-metadata';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, Module, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../../src/app.module';
import { AuditService } from '../../src/audit/audit.service';
import { SESSION_COOKIE } from '../../src/auth/session-cookie';
import { configureHttp } from '../../src/common/errors/http-exception.filter';
import { getSession } from '../../src/common/guards/session.guard';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedAccount, seedHub } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 180_000;
const PASSWORD = 'Aa1!aaaa';
const CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\ngmail_push:\n  oidc_audience: https://app.example.test/internal/gmail/push\n  oidc_service_account: push@example.test\nmail:\n  signing_key_param: /test/secrets/mail-signing-key\n  temp_dir: /tmp/mail-alias\n';

@Controller('probe')
class WhoAmIController {
  @Get('whoami')
  whoami(@Req() request: object) {
    return getSession(request);
  }
}
@Module({ controllers: [WhoAmIController] })
class ProbeModule {}

describe('đăng xuất (DSN-1/API-02, DSN-1/RZ-09, SPEC-1/R-09)', () => {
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
    pool = new Pool({ connectionString: database.connectionUri });
    for (const role of ['mailalias_api', 'mailalias_audit_cleanup']) {
      await pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${role}') THEN CREATE ROLE ${role} NOLOGIN; END IF; END $$`);
    }
    dir = mkdtempSync(join(tmpdir(), 'logout-'));
    for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => /^000[1-4]_/.test(name))) writeFileSync(join(dir, file), readFileSync(join(MIGRATIONS_DIR, file)));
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

  const loginCookie = async (address: string): Promise<string> => {
    const response = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address, password: PASSWORD }) });
    expect(response.status).toBe(200);
    return (response.headers.get('set-cookie') ?? '').split(';')[0]!;
  };
  const logout = (cookie?: string) => fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: cookie ? { cookie } : {} });
  const whoami = (cookie: string) => fetch(`${baseUrl}/probe/whoami`, { headers: { cookie } });
  const sessions = async (): Promise<number> => Number((await pool.query('SELECT count(*) FROM session')).rows[0].count);
  const logoutAudits = async () =>
    (await pool.query<{ actor: string; target: string; result: string; source_ip: string }>("SELECT actor, target, result, host(source_ip) AS source_ip FROM audit_entry WHERE action = 'logout' AND at >= $1", [testStart])).rows;

  it('SPEC-1/AC-15 đăng xuất thu hồi phiên ở server trước khi xác nhận: 204, cookie bị xóa, token cũ nhận 401', async () => {
    const { account } = await seedAccount(pool, { hubId });
    const cookie = await loginCookie(account.address);
    expect((await whoami(cookie)).status).toBe(200);

    const response = await logout(cookie);
    expect(response.status).toBe(204);
    expect(response.headers.get('set-cookie')).toMatch(new RegExp(`^${SESSION_COOKIE}=;.*Expires=Thu, 01 Jan 1970`));
    // Lúc nhận 204 phiên đã bị xóa khỏi kho (commit xong rồi mới xác nhận).
    expect(await sessions()).toBe(0);
    expect((await whoami(cookie)).status).toBe(401);
  });

  it('SPEC-1/AC-51 đăng xuất thành công (204) khi token thiếu, hết hạn hoặc đã thu hồi', async () => {
    const { account } = await seedAccount(pool, { hubId });
    expect((await logout()).status).toBe(204);

    const expiredToken = randomBytes(32).toString('base64url');
    await pool.query("INSERT INTO session (token_hash, account_id, created_at, expires_at) VALUES ($1, $2, now() - interval '2 days', now() - interval '1 day')", [
      createHash('sha256').update(expiredToken).digest(),
      account.id,
    ]);
    const expired = await logout(`${SESSION_COOKIE}=${expiredToken}`);
    expect(expired.status).toBe(204);
    expect(expired.headers.get('set-cookie')).toContain('Expires=Thu, 01 Jan 1970');

    const cookie = await loginCookie(account.address);
    expect((await logout(cookie)).status).toBe(204);
    expect((await logout(cookie)).status).toBe(204);
    expect((await logout(`${SESSION_COOKIE}=khong-phai-token`)).status).toBe(204);
    expect((await logout(`${SESSION_COOKIE}=${randomBytes(32).toString('base64url')}`)).status).toBe(204);
  });

  it('SPEC-1/R-19 đúng một bản ghi audit khi có phiên bị thu hồi, không có khi token thiếu hay đã thu hồi', async () => {
    const { account } = await seedAccount(pool, { hubId });
    const cookie = await loginCookie(account.address);
    await logout();
    await logout(`${SESSION_COOKIE}=khong-phai-token`);
    expect(await logoutAudits()).toEqual([]);
    await logout(cookie);
    await logout(cookie);
    expect(await logoutAudits()).toEqual([{ actor: account.address, target: account.address, result: 'success', source_ip: '127.0.0.1' }]);
  });

  it('SPEC-1/R-09 lỗi hạ tầng giữa chừng (ghi audit lỗi) không được xác nhận: 500, không xóa cookie, phiên còn nguyên', async () => {
    const { account } = await seedAccount(pool, { hubId });
    const cookie = await loginCookie(account.address);
    const spy = vi.spyOn(app.get(AuditService, { strict: false }), 'append').mockRejectedValueOnce(new Error('hỏng'));
    const response = await logout(cookie);
    spy.mockRestore();
    expect(response.status).toBe(500);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await sessions()).toBe(1);
    expect((await whoami(cookie)).status).toBe(200);
  });

  it('DSN-1/RZ-09 chỉ thu hồi phiên của token đó: phiên khác của cùng tài khoản và của tài khoản khác còn nguyên', async () => {
    const { account } = await seedAccount(pool, { hubId });
    const { account: other } = await seedAccount(pool, { hubId });
    const first = await loginCookie(account.address);
    const second = await loginCookie(account.address);
    const third = await loginCookie(other.address);
    expect((await logout(first)).status).toBe(204);
    expect(await sessions()).toBe(2);
    expect((await whoami(second)).status).toBe(200);
    expect((await whoami(third)).status).toBe(200);
  });
});
