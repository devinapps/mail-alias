import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MIGRATIONS_DIR } from '../../src/db/migrate';
import { seedAccount, seedHub } from '../support/accounts';
import { startHarness, type Harness } from '../support/app-harness';

vi.setConfig({ testTimeout: 120_000 });

// PLAN-3/TK-48: ma trận quyền. Danh sách route lập từ metadata của mọi controller /api/admin mà AppModule thật đăng ký (P-01 tới P-14 của SPEC-2 nằm
// trong đó), không viết tay, nên route mới tự vào ma trận. Chuyển hub và retire trả 501 trong MVP (SRC-71): 401/403 phải đi trước 501.
const PASSWORD = 'Aa1!aaaa';
const JSON_HEADERS = { 'content-type': 'application/json' };
const SAMPLE_ID = '00000000-0000-4000-8000-000000000000';
// Bảng phiên, đăng nhập và audit được phép đổi khi đăng nhập hay khi bị từ chối (R-23 ghi cả nhánh lỗi); mọi bảng khác phải giữ nguyên.
const VOLATILE_TABLES = new Set(['session', 'login_failure', 'login_lock', 'login_account_reset', 'audit_entry', 'schema_migrations']);

interface Route {
  method: string;
  path: string;
}

const join_ = (...parts: string[]): string => `/${parts.map((part) => part.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`;

function adminRoutes(harness: Harness): Route[] {
  const routes: Route[] = [];
  const seen = new Set<unknown>();
  for (const module of harness.app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...args: never[]) => unknown) | undefined;
      if (!controller || seen.has(controller)) continue;
      seen.add(controller);
      const prefixes = [Reflect.getMetadata(PATH_METADATA, controller) as string | string[]].flat();
      const proto = controller.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(proto)) {
        const handler = proto[name];
        if (name === 'constructor' || typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const paths = [(Reflect.getMetadata(PATH_METADATA, handler) as string | string[] | undefined) ?? ''].flat();
        for (const prefix of prefixes) {
          for (const path of paths) {
            const full = join_(prefix, path).replace(/:[A-Za-z_]+/g, SAMPLE_ID);
            if (full.startsWith('/api/admin')) routes.push({ method: RequestMethod[method], path: full });
          }
        }
      }
    }
  }
  return routes.sort((a, b) => `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`));
}

describe('ma trận quyền /api/admin (PLAN-3/TK-48)', () => {
  let harness: Harness;
  let pool: Pool;
  let routes: Route[];

  beforeAll(async () => {
    harness = await startHarness();
    pool = harness.pool;
    for (const file of ['0006_import_staged.sql', '0044_admin_job.sql', '0047_admin_job_upgrade.sql']) await pool.query(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
    routes = adminRoutes(harness);
  }, 240_000);

  afterAll(async () => {
    await harness?.close();
  });

  const call = (cookie: string | undefined, route: Route): Promise<Response> =>
    fetch(`${harness.baseUrl}${route.path}`, {
      method: route.method,
      headers: { ...(cookie === undefined ? {} : { cookie }), ...JSON_HEADERS, 'x-confirm-address': 'x@example.invalid' },
      ...(route.method === 'GET' || route.method === 'HEAD' ? {} : { body: JSON.stringify({ confirm: true }) }),
    });

  const snapshot = async (): Promise<Record<string, unknown[]>> => {
    const tables = (await pool.query<{ name: string }>("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1")).rows
      .map((row) => row.name)
      .filter((name) => !VOLATILE_TABLES.has(name));
    const result: Record<string, unknown[]> = {};
    for (const name of tables) result[name] = (await pool.query(`SELECT * FROM "${name}" ORDER BY 1`)).rows;
    return result;
  };

  it('SPEC-2/AC-02 phiên alias gọi từng route admin (P-01 tới P-14): mỗi lời gọi trả 403 và không có gì thay đổi', async () => {
    // Đủ route của P-01 tới P-14 có trong danh sách lập từ controller.
    const listed = routes.map((route) => `${route.method} ${route.path.replace(SAMPLE_ID, ':id')}`);
    for (const expected of [
      'GET /api/admin/accounts', // P-01
      'POST /api/admin/aliases', // P-02
      'POST /api/admin/health/delegation', // P-06
      'GET /api/admin/reconciliation', // P-07
      'POST /api/admin/announcements', // P-08
      'POST /api/admin/conversions/to-alias/preview', // P-09
      'POST /api/admin/moves', // P-10
      'POST /api/admin/upgrades/preview', // P-11
      'POST /api/admin/hubs/:id/retire', // P-13
    ]) expect(listed).toContain(expected);

    const hubId = await seedHub(pool);
    const alias = (await seedAccount(pool, { hubId })).account;
    await seedAccount(pool, { role: 'admin', hubId: null });
    const login = await fetch(`${harness.baseUrl}/api/auth/login`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ address: alias.address, password: PASSWORD }) });
    expect(login.status).toBe(200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;

    const before = await snapshot();
    const statuses: string[] = [];
    for (const route of routes) statuses.push(`${route.method} ${route.path} ${(await call(cookie, route)).status}`);
    expect(statuses).toEqual(routes.map((route) => `${route.method} ${route.path} 403`));
    expect(await snapshot()).toEqual(before);
  });

  it('PLAN-3/TK-48: không có phiên, mọi route admin trả 401 (kể cả chuyển hub và retire vốn trả 501 trong MVP)', async () => {
    const statuses: string[] = [];
    for (const route of routes) statuses.push(`${route.method} ${route.path} ${(await call(undefined, route)).status}`);
    expect(statuses).toEqual(routes.map((route) => `${route.method} ${route.path} 401`));
  });
});
