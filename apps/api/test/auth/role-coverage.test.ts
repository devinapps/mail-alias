import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ROLE_PREFIXES, requiredRoleFor, unlabelledRoutes } from '../../src/auth/route-roles';
import { Roles } from '../../src/common/guards/roles.guard';
import { startHarness, type Harness } from '../support/app-harness';
import { MailboxProbesModule } from '../support/mailbox-probes';
import { type DiscoveredRoute, discoverRoutes } from '../support/routes';

vi.setConfig({ testTimeout: 120_000 });

describe('mọi route dưới tiền tố có vai trò đều khai @Roles (SPEC-1/R-16, DSN-1/RZ-16)', () => {
  let harness: Harness;
  let routes: DiscoveredRoute[];

  beforeAll(async () => {
    harness = await startHarness([MailboxProbesModule]);
    routes = discoverRoutes(harness.app);
  }, 240_000);
  afterAll(async () => harness?.close());

  it('SPEC-1/R-16 bảng tiền tố: /api/admin là admin; /api/mail, /api/calendar, /api/files, /api/docs, /api/sso là alias', () => {
    expect(ROLE_PREFIXES.map((entry) => [entry.prefix, entry.role])).toEqual([
      ['/api/admin', 'admin'],
      ['/api/mail', 'alias'],
      ['/api/calendar', 'alias'],
      ['/api/files', 'alias'],
      ['/api/docs', 'alias'],
      ['/api/sso', 'alias'],
    ]);
    expect(requiredRoleFor('/api/admin/accounts/x')).toBe('admin');
    expect(requiredRoleFor('/api/mail')).toBe('alias');
    expect(requiredRoleFor('/api/mailbox')).toBeNull();
    expect(requiredRoleFor('/api/auth/login')).toBeNull();
  });

  it('SPEC-1/R-16 mọi route thật của app dưới các tiền tố đó khai đúng @Roles của tiền tố, không route nào công khai', () => {
    const covered = routes.filter((route) => requiredRoleFor(route.path) !== null);
    expect(covered.map((route) => route.path)).toEqual(expect.arrayContaining(['/api/admin/accounts/:id/temporary-password', '/api/admin/accounts/:id/security-history', '/api/mail/inbox', '/api/sso/launch']));
    expect(unlabelledRoutes(routes)).toEqual([]);
    expect(covered.filter((route) => route.public)).toEqual([]);
  });

  it('SPEC-1/R-16 route thiếu @Roles, sai vai trò hay công khai dưới tiền tố bị bắt (các PLAN sau thêm controller sẽ đỏ)', async () => {
    @Controller('api/mail')
    class Forgotten {
      @Get('moi')
      fresh() {
        return {};
      }
    }
    @Roles('admin')
    @Controller('api/calendar')
    class WrongRole {
      @Get('sai')
      wrong() {
        return {};
      }
    }
    @Module({ controllers: [Forgotten, WrongRole] })
    class BadModule {}
    @Module({ imports: [BadModule] })
    class BadRoot {}
    const app = await NestFactory.create<NestExpressApplication>(BadRoot, { logger: false });
    await app.init();
    const found = discoverRoutes(app);
    await app.close();
    expect(unlabelledRoutes(found)).toEqual(['GET /api/mail/moi', 'GET /api/calendar/sai']);
  });

  it('SPEC-1/R-16 đường dẫn dạng mảng, chữ hoa và tham số ngay dưới /api không lọt qua bộ quét; kiểu đường dẫn lạ làm test đỏ thay vì bị bỏ qua', async () => {
    @Controller(['api/files', 'khac'])
    class ManyPaths {
      @Get('mot')
      one() {
        return {};
      }
    }
    @Controller('api/Docs')
    class UpperCase {
      @Get('x')
      x() {
        return {};
      }
    }
    @Controller('api')
    class Wildcard {
      @Get(':section/y')
      y() {
        return {};
      }
    }
    @Module({ controllers: [ManyPaths, UpperCase, Wildcard] })
    class TrickyModule {}
    @Module({ imports: [TrickyModule] })
    class TrickyRoot {}
    const app = await NestFactory.create<NestExpressApplication>(TrickyRoot, { logger: false });
    await app.init();
    const found = discoverRoutes(app);
    await app.close();
    expect(unlabelledRoutes(found).sort()).toEqual(['GET /api/:section/y', 'GET /api/Docs/x', 'GET /api/files/mot']);

    @Controller({ path: /regex/ as never })
    class Regexy {
      @Get('z')
      z() {
        return {};
      }
    }
    @Module({ controllers: [Regexy] })
    class RegexModule {}
    @Module({ imports: [RegexModule] })
    class RegexRoot {}
    const regexApp = await NestFactory.create<NestExpressApplication>(RegexRoot, { logger: false });
    await regexApp.init();
    expect(() => discoverRoutes(regexApp)).toThrow(/không phải chuỗi/);
    await regexApp.close();
  });
});
