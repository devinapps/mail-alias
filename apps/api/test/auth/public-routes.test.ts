import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Controller, Get, HttpCode, Module, Post, RequestMethod, SetMetadata, UseGuards } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { Public } from '../../src/auth/public.decorator';
import { REVIEWED_PUBLIC_ROUTES, type ReviewedRoute } from '../../src/auth/public-routes.reviewed';
import { JwtOidcVerifier, OIDC_VERIFIER, PUBSUB_OIDC_OPTIONS, PubsubOidcGuard } from '../../src/auth/pubsub-oidc.guard';
import { HttpExceptionFilter } from '../../src/common/errors/http-exception.filter';
import { PUBLIC_ROUTE } from '../../src/common/guards/session.guard';
import { createLogger } from '../../src/common/logging/logger';

const CONFIG =
  'ops:\n  mailbox: ops@example.test\nrelease:\n  lock_stale_after: 15m\nweb:\n  origin: https://app.example.test\nhttp:\n  body_limit_bytes: 1048576\n';

// Route thử, thêm vào app thật (AppModule): một route mới chưa khai báo, một route chỉ mang metadata tự đặt, và endpoint Gmail push
// thay cho endpoint thật của PLAN mail (cùng đường dẫn, cùng @Public() và guard OIDC).
@Controller('probe')
class UnlistedController {
  @Get('moi-chua-khai-bao')
  fresh() {
    return { secret: 'du-lieu-can-phien' };
  }

  // Metadata tự đặt không phải cách miễn phiên: chỉ @Public() mới miễn (DSN-1/RZ-06).
  @SetMetadata('public', true)
  @SetMetadata('isPublic', true)
  @Get('metadata-tu-dat')
  homemade() {
    return { secret: 'du-lieu-can-phien' };
  }

  @Post('ghi')
  write() {
    return { secret: 'du-lieu-can-phien' };
  }
}

@Controller('internal/gmail')
class GmailPushProbeController {
  @Public()
  @UseGuards(PubsubOidcGuard)
  @Post('push')
  @HttpCode(204)
  push(): void {}
}

@Module({
  controllers: [UnlistedController, GmailPushProbeController],
  providers: [
    PubsubOidcGuard,
    { provide: PUBSUB_OIDC_OPTIONS, useValue: { audience: 'https://api.example.invalid', serviceAccount: 'sa@example.invalid' } },
    { provide: OIDC_VERIFIER, useValue: new JwtOidcVerifier({ keys: async () => undefined, clock: { now: () => new Date() } }) },
  ],
})
class ProbeModule {}

interface DiscoveredRoute {
  method: string;
  path: string;
  public: boolean;
}

const join2 = (...parts: unknown[]): string =>
  `/${parts
    .filter((part): part is string => typeof part === 'string')
    .join('/')
    .split('/')
    .filter(Boolean)
    .join('/')}`;

// Mọi route của app đang chạy, đọc từ metadata của mọi controller trong mọi module.
function discoverRoutes(app: NestExpressApplication): DiscoveredRoute[] {
  const routes: DiscoveredRoute[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const type = wrapper.metatype as (new (...args: never[]) => object) | null;
      if (!type) continue;
      for (const name of Object.getOwnPropertyNames(type.prototype)) {
        const handler = (type.prototype as Record<string, unknown>)[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (method === undefined) continue;
        routes.push({
          method: RequestMethod[method]!,
          path: join2(Reflect.getMetadata(PATH_METADATA, type), Reflect.getMetadata(PATH_METADATA, handler)),
          public: Reflect.getMetadata(PUBLIC_ROUTE, handler) === true || Reflect.getMetadata(PUBLIC_ROUTE, type) === true,
        });
      }
    }
  }
  return routes;
}

const key = (route: { method: string; path: string }): string => `${route.method} ${route.path}`;

// Route @Public() không nằm trong danh sách đã review (DSN-1/RZ-06: test liệt kê mọi route @Public() so với danh sách).
const unreviewedPublicRoutes = (routes: DiscoveredRoute[], reviewed: readonly ReviewedRoute[]): string[] => {
  const listed = new Set(reviewed.map(key));
  return routes.filter((route) => route.public && !listed.has(key(route))).map(key);
};

describe('danh sách công khai được review (SPEC-1/R-06, DSN-1/RZ-06, DSN-1/API-14)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let dir: string;
  let app: NestExpressApplication;
  let baseUrl: string;
  let routes: DiscoveredRoute[];

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'public-routes-'));
    writeFileSync(join(dir, 'config.yaml'), CONFIG);
    process.env.CONFIG_FILE = join(dir, 'config.yaml');
    process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1:1/unused';

    @Module({ imports: [AppModule, ProbeModule] })
    class RootModule {}
    app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false });
    app.useGlobalFilters(new HttpExceptionFilter(createLogger()));
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    routes = discoverRoutes(app);
  }, 60_000);

  afterAll(async () => {
    await app?.close();
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const call = (route: { method: string; path: string }) =>
    fetch(`${baseUrl}${route.path.replace(/:[^/]+/g, 'x')}`, { method: route.method, headers: { 'content-type': 'application/json' }, body: route.method === 'GET' ? undefined : '{}' });

  it('SPEC-1/AC-10 mọi route của app ngoài danh sách công khai trả 401 khi không có phiên; path lạ trả 404', async () => {
    expect(routes.length).toBeGreaterThan(3);
    const protectedRoutes = routes.filter((route) => !route.public);
    expect(protectedRoutes.map(key)).toEqual(expect.arrayContaining(['GET /probe/moi-chua-khai-bao', 'POST /probe/ghi']));
    for (const route of protectedRoutes) {
      const response = await call(route);
      expect(response.status, key(route)).toBe(401);
      expect(JSON.stringify(await response.json()), key(route)).not.toContain('du-lieu-can-phien');
    }
    for (const method of ['GET', 'POST', 'DELETE']) {
      expect((await call({ method, path: '/khong-ton-tai' })).status, `${method} /khong-ton-tai`).toBe(404);
    }
  });

  it('SPEC-1/AC-10 endpoint sức khỏe trong danh sách công khai không cần phiên và chỉ trả status và version (SPEC-1/R-06)', async () => {
    const health = routes.find((route) => key(route) === 'GET /api/health/live');
    expect(health, 'HealthModule phải nằm trong AppModule').toBeDefined();
    expect(health!.public).toBe(true);
    const response = await call(health!);
    expect([200, 503]).toContain(response.status);
    expect(Object.keys((await response.json()) as object).every((name) => name === 'status' || name === 'version')).toBe(true);
  });

  it('SPEC-1/AC-112 route mới chưa đưa vào danh sách trả 401 vì được bảo vệ mặc định; metadata tự đặt không miễn phiên', async () => {
    for (const path of ['/probe/moi-chua-khai-bao', '/probe/metadata-tu-dat']) {
      expect((await fetch(`${baseUrl}${path}`)).status, path).toBe(401);
    }
    expect((await fetch(`${baseUrl}/probe/ghi`, { method: 'POST' })).status).toBe(401);
  });

  it('SPEC-1/AC-112 mọi route @Public() của app đều có trong danh sách đã review, và bắt được route @Public() chưa review', () => {
    expect(unreviewedPublicRoutes(routes, REVIEWED_PUBLIC_ROUTES)).toEqual([]);
    const sneaky: DiscoveredRoute = { method: 'GET', path: '/api/moi-cong-khai', public: true };
    expect(unreviewedPublicRoutes([...routes, sneaky], REVIEWED_PUBLIC_ROUTES)).toEqual(['GET /api/moi-cong-khai']);
  });

  it('SPEC-1/AC-112 danh sách đã review đúng là đăng nhập, đăng xuất, sức khỏe và Gmail push (SSO công khai chưa có đường dẫn trong DSN-1)', () => {
    expect(REVIEWED_PUBLIC_ROUTES.map(key).sort()).toEqual([
      'GET /api/health/live',
      'POST /api/auth/login',
      'POST /api/auth/logout',
      'POST /internal/gmail/push',
    ]);
    for (const route of REVIEWED_PUBLIC_ROUTES) expect(route.basis, key(route)).toMatch(/\b(SPEC-1\/R-06|DSN-1\/API-\d+)/);
  });

  it('SPEC-1/AC-111 endpoint Gmail push trong danh sách công khai vẫn trả 401 khi không có token OIDC', async () => {
    const push = routes.find((route) => key(route) === 'POST /internal/gmail/push');
    expect(push?.public).toBe(true);
    expect((await call(push!)).status).toBe(401);
  });

  it('SPEC-1/AC-25 không route công khai nào nhận địa chỉ email để đặt lại mật khẩu (phần máy chủ)', () => {
    const resetLike = /reset|forgot|recover|password|mat-khau/i;
    for (const route of [...REVIEWED_PUBLIC_ROUTES, ...routes.filter((r) => r.public)]) {
      expect(route.path, key(route)).not.toMatch(resetLike);
    }
  });
});
