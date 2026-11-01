import 'reflect-metadata';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module';
import { CONFIG } from '../../src/common/config/config.module';
import { configureCors } from '../../src/common/cors';
import { BASE_CONFIG, BASE_CONFIG_VALUES } from '../support/base-config';
import { FakeSsmModule } from '../support/app-harness';

const STAGING = 'https://staging.app';
const PRODUCTION = 'https://app';

@Module({ imports: [AppModule, FakeSsmModule] })
class RootModule {}

const apps: NestExpressApplication[] = [];

describe('CORS theo từng môi trường (SPEC-4/R-13, DSN-1/RZ-89)', () => {
  const saved = { CONFIG_FILE: process.env.CONFIG_FILE, DATABASE_URL: process.env.DATABASE_URL };
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cors-env-'));
    process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1:1/unused';
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  afterAll(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });

  // Dựng backend của một môi trường như main.ts: origin lấy từ cấu hình của môi trường (config.web.origin) rồi mới configureCors.
  async function startBackend(name: string, webOrigin: string): Promise<string> {
    const file = join(dir, `${name}.yaml`);
    writeFileSync(file, BASE_CONFIG.replace(BASE_CONFIG_VALUES.webOrigin, webOrigin));
    process.env.CONFIG_FILE = file;
    const app = await NestFactory.create<NestExpressApplication>(RootModule, { logger: false });
    configureCors(app, { webOrigin: app.get<{ web: { origin: string } }>(CONFIG).web.origin });
    await app.listen(0, '127.0.0.1');
    apps.push(app);
    return `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  }

  // fetch của Node không cho đặt Origin tùy ý; dùng node:http.
  function preflight(base: string, origin: string) {
    return new Promise<Record<string, string | string[] | undefined>>((resolve, reject) => {
      const req = request(
        new URL('/', base),
        { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST' } },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.headers));
        },
      );
      req.on('error', reject);
      req.end();
    });
  }

  it('SPEC-4/AC-77 backend staging chỉ cho origin staging, backend production chỉ cho origin production', async () => {
    const staging = await startBackend('staging', STAGING);
    const production = await startBackend('production', PRODUCTION);

    expect((await preflight(staging, STAGING))['access-control-allow-origin']).toBe(STAGING);
    expect((await preflight(staging, PRODUCTION))['access-control-allow-origin']).toBeUndefined();
    expect((await preflight(production, PRODUCTION))['access-control-allow-origin']).toBe(PRODUCTION);
    expect((await preflight(production, STAGING))['access-control-allow-origin']).toBeUndefined();
  });

  it('SPEC-4/AC-77 có credentials thì allow-origin không bao giờ là *', async () => {
    const staging = await startBackend('staging-credentials', STAGING);
    for (const origin of [STAGING, PRODUCTION]) {
      const headers = await preflight(staging, origin);
      expect(headers['access-control-allow-origin']).not.toBe('*');
    }
    expect((await preflight(staging, STAGING))['access-control-allow-credentials']).toBe('true');
  });
});
