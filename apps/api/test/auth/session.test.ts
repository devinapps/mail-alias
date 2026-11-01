import 'reflect-metadata';
import { createHash, randomBytes } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, Module, Post, Req, Res } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AlertIncidentRepository } from '../../src/alerts/alert-incident.repository';
import { AlertIncidentService } from '../../src/alerts/alert-incident.service';
import { CookieSessionReader } from '../../src/auth/session-reader';
import { SessionRepository } from '../../src/auth/session.repository';
import { SESSION_CLOCK, SESSION_TTL_SECONDS, SessionService } from '../../src/auth/session.service';
import { SESSION_COOKIE, clearedSessionCookie } from '../../src/auth/session-cookie';
import { clearSessionCookie } from '../../src/common/session-cookie';
import { HttpExceptionFilter } from '../../src/common/errors/http-exception.filter';
import { Public, SESSION_READER, SessionGuard, getSession } from '../../src/common/guards/session.guard';
import { createLogger } from '../../src/common/logging/logger';
import { PG_POOL } from '../../src/db/db.module';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { seedAccount, seedHub } from '../support/accounts';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
// Bảng session chỉ cần migration 0001 (account) và 0002 (session); các migration sau cần role của môi trường.
const MIGRATION_FILES = ['0001_hub_account.sql', '0002_session_login.sql'];
const TTL_SECONDS = 24 * 3600;
const T0 = new Date('2026-03-10T08:00:00.000Z');
const at = (offsetSeconds: number): Date => new Date(T0.getTime() + offsetSeconds * 1000);

class FakeClock {
  current = T0;
  now(): Date {
    return this.current;
  }
}

// Route giả cần phiên: mặc định SessionGuard toàn cục chặn, không route nào @Public().
@Controller('probe')
class ProbeController {
  constructor(private readonly sessions: SessionService) {}

  @Get('protected')
  protectedRoute(@Req() request: Request) {
    const session = getSession(request);
    return { ok: true, accountId: session?.accountId, role: session?.role };
  }

  // Thay cho đăng nhập của TK-05 (route công khai): chỉ để thử cổng phiên với phiên do SessionService mở.
  @Public()
  @Post('open/:accountId')
  async open(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const opened = await this.sessions.create(String(request.params.accountId));
    response.setHeader('Set-Cookie', opened.cookie);
    return { token: opened.token };
  }

  // Thay cho đăng xuất của AuthController: ghi header xóa bằng hàm dùng chung với đăng nhập.
  @Public()
  @Post('close')
  close(@Res({ passthrough: true }) response: Response) {
    clearSessionCookie(response);
    return { ok: true };
  }
}

describe('phiên (DSN-1/RZ-05, DSN-1/RZ-07, DSN-1/DM-08..DM-10)', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;
  let app: NestExpressApplication;
  let baseUrl: string;
  let sessions: SessionService;
  const clock = new FakeClock();
  // Alias chỉ có phiên dùng được khi có hub dùng được (DSN-1/API-18): các test cổng phiên dùng chung một hub.
  let defaultHub: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = new Pool({ connectionString: database.connectionUri });
    dir = mkdtempSync(join(tmpdir(), 'session-'));
    for (const file of MIGRATION_FILES) copyFileSync(join(MIGRATIONS_DIR, file), join(dir, file));
    await runMigrations(pool, { dir });

    @Module({
      controllers: [ProbeController],
      providers: [
        { provide: PG_POOL, useValue: pool },
        { provide: SESSION_CLOCK, useValue: clock },
        { provide: SESSION_TTL_SECONDS, useValue: TTL_SECONDS },
        SessionRepository,
        SessionService,
        AlertIncidentRepository,
        AlertIncidentService,
        CookieSessionReader,
        { provide: SESSION_READER, useExisting: CookieSessionReader },
        { provide: APP_GUARD, useClass: SessionGuard },
      ],
    })
    class ProbeModule {}

    defaultHub = await seedHub(pool);
    app = await NestFactory.create<NestExpressApplication>(ProbeModule, { logger: false });
    app.useGlobalFilters(new HttpExceptionFilter(createLogger()));
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    sessions = app.get(SessionService);
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await database?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    clock.current = T0;
    await pool.query('DELETE FROM session');
    await pool.query('DELETE FROM account');
  });

  afterEach(() => {
    clock.current = T0;
  });

  const call = (cookie?: string, headers: Record<string, string> = {}) =>
    fetch(`${baseUrl}/probe/protected`, { headers: { ...(cookie ? { cookie } : {}), ...headers } });
  const withToken = (token: string): string => `${SESSION_COOKIE}=${token}`;

  it('SPEC-1/AC-08 phiên tạo 08:00:00, TTL 24 giờ: 07:59:59 thành công, 08:00:00 và 08:00:01 ngày sau trả 401', async () => {
    const { account } = await seedAccount(pool, { hubId: defaultHub });
    const expected: [number, number][] = [
      [TTL_SECONDS - 1, 200],
      [TTL_SECONDS, 401],
      [TTL_SECONDS + 1, 401],
    ];
    for (const [age, status] of expected) {
      clock.current = T0;
      const { token } = await sessions.create(account.id);
      clock.current = at(age);
      expect((await call(withToken(token))).status, `tuổi ${age} giây`).toBe(status);
    }
  });

  it('SPEC-1/AC-08 request không có cookie, hoặc cookie không phải token đã cấp, trả 401 (DSN-1/API-12)', async () => {
    expect((await call()).status).toBe(401);
    expect((await call(withToken(randomBytes(32).toString('base64url')))).status).toBe(401);
    expect((await call(withToken('khong-phai-token'))).status).toBe(401);
    expect((await call(withToken(''))).status).toBe(401);
  });

  it('SPEC-1/AC-11 ticket SSO, authorization code và browser-session ID đều nhận 401 (DSN-1/RZ-07, API-13); chỉ chứng minh cổng chỉ đọc cookie phiên của app và chỉ nhận token có dòng trong session, chưa có bảng SSO thật hay route Inbox', async () => {
    const hub = await seedHub(pool);
    const { account } = await seedAccount(pool, { hubId: hub });
    const { token } = await sessions.create(account.id);
    // Sanity: phiên thật của chính alias đó vào được; ba giá trị SSO thì không, dù nằm ở cookie của app, cookie khác hay header.
    expect((await call(withToken(token))).status).toBe(200);

    const sso = {
      ticket: randomBytes(32).toString('base64url'),
      authorizationCode: randomBytes(32).toString('base64url'),
      browserSessionId: randomBytes(32).toString('base64url'),
    };
    for (const [kind, value] of Object.entries(sso)) {
      expect((await call(withToken(value))).status, `${kind} làm cookie phiên của app`).toBe(401);
      expect((await call(`sso_${kind}=${value}`)).status, `${kind} ở cookie khác`).toBe(401);
      expect((await call(undefined, { authorization: `Bearer ${value}` })).status, `${kind} ở header Authorization`).toBe(401);
    }
    // Token phiên đặt ở nơi không phải cookie phiên của app cũng không được nhận.
    expect((await call(undefined, { authorization: `Bearer ${token}` })).status).toBe(401);
    expect((await call(`sso_ticket=${token}`)).status).toBe(401);
  });

  it('DSN-1/DM-08 token 32 byte base64url; DB chỉ giữ SHA-256, không giữ token; expires_at = created_at + TTL (DM-10)', async () => {
    const { account } = await seedAccount(pool, { hubId: defaultHub });
    const { token, expiresAt } = await sessions.create(account.id);

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(expiresAt).toEqual(at(TTL_SECONDS));

    const { rows } = await pool.query<{ token_hash: Buffer; account_id: string; created_at: Date; expires_at: Date }>(
      'SELECT token_hash, account_id, created_at, expires_at FROM session',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash.equals(createHash('sha256').update(token).digest())).toBe(true);
    expect(rows[0]!.account_id).toBe(account.id);
    expect(rows[0]!.created_at).toEqual(T0);
    expect(rows[0]!.expires_at).toEqual(at(TTL_SECONDS));
    // Không cột nào lưu token gốc, dưới dạng nào.
    const dump = JSON.stringify(rows[0], (_key, value) => (Buffer.isBuffer(value) ? value.toString('hex') : value));
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(Buffer.from(token, 'base64url').toString('hex'));
  });

  it('DSN-1/DM-08 hai phiên của cùng tài khoản có token và băm khác nhau', async () => {
    const { account } = await seedAccount(pool, { hubId: defaultHub });
    const first = await sessions.create(account.id);
    const second = await sessions.create(account.id);
    expect(first.token).not.toBe(second.token);
    const { rows } = await pool.query('SELECT token_hash FROM session');
    expect(rows).toHaveLength(2);
  });

  it('DSN-1/DM-08 cookie phiên HttpOnly, Secure, SameSite=Strict, hết hạn đúng lúc phiên hết hạn', async () => {
    const { account } = await seedAccount(pool, { hubId: defaultHub });
    const response = await fetch(`${baseUrl}/probe/open/${account.id}`, { method: 'POST' });
    const setCookie = response.headers.get('set-cookie') ?? '';
    const [pair, ...attributes] = setCookie.split(';').map((part) => part.trim());
    const token = ((await response.json()) as { token: string }).token;

    expect(pair).toBe(`${SESSION_COOKIE}=${token}`);
    expect(attributes).toEqual(expect.arrayContaining(['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']));
    expect(attributes).toContain(`Expires=${at(TTL_SECONDS).toUTCString()}`);
  });

  it('SPEC-4/AC-80 đăng nhập trả cookie đủ HttpOnly, Secure, SameSite=Strict, Path=/ và đăng xuất xóa đúng cookie đó', async () => {
    const { account } = await seedAccount(pool, { hubId: defaultHub });
    const login = await fetch(`${baseUrl}/probe/open/${account.id}`, { method: 'POST' });
    const logout = await fetch(`${baseUrl}/probe/close`, { method: 'POST' });
    const parts = (response: { headers: Headers }): string[] => (response.headers.get('set-cookie') ?? '').split(';').map((part) => part.trim());
    const [loginPair, ...loginAttributes] = parts(login);
    const [logoutPair, ...logoutAttributes] = parts(logout);
    const flags = ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/'];
    expect(loginAttributes).toEqual(expect.arrayContaining(flags));
    expect(loginPair.split('=')[0]).toBe(SESSION_COOKIE);
    expect(logoutPair).toBe(`${SESSION_COOKIE}=`);
    expect(logoutAttributes).toEqual(expect.arrayContaining([...flags, 'Expires=Thu, 01 Jan 1970 00:00:00 GMT']));
  });

  it('DSN-1/DM-08 cookie xóa phiên hết hạn ngay và không mang token', () => {
    const cleared = clearedSessionCookie();
    expect(cleared).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
    expect(cleared).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    expect(cleared).toMatch(/HttpOnly/);
    expect(cleared).toMatch(/Secure/);
    expect(cleared).toMatch(/SameSite=Strict/);
  });

  it('SPEC-1/R-16 vai trò đọc từ account.role ở mỗi request, không từ token', async () => {
    const { account } = await seedAccount(pool, { role: 'alias', hubId: defaultHub });
    const { token } = await sessions.create(account.id);
    expect(await (await call(withToken(token))).json()).toMatchObject({ accountId: account.id, role: 'alias' });

    await pool.query("UPDATE account SET role = 'admin' WHERE id = $1", [account.id]);
    expect(await (await call(withToken(token))).json()).toMatchObject({ accountId: account.id, role: 'admin' });
  });

  it('DSN-1/DM-09 xóa tài khoản xóa theo mọi phiên của nó: token cũ nhận 401', async () => {
    const { account } = await seedAccount(pool, { hubId: defaultHub });
    const { token } = await sessions.create(account.id);
    expect((await call(withToken(token))).status).toBe(200);
    await pool.query('DELETE FROM account WHERE id = $1', [account.id]);
    expect((await call(withToken(token))).status).toBe(401);
  });
});
