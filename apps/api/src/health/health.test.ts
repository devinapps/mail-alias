import 'reflect-metadata';
import { Global, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PG_POOL } from '../db/db.module';
import { REFERENCE_ID_PATTERN } from '../common/errors/reference-id';
import { createLogger } from '../common/logging/logger';
import {
  HEALTH_DB_TIMEOUT_MS,
  HEALTH_LOGGER,
  HealthController,
  RELEASE_VERSION,
} from './health.controller';
import { HealthModule } from './health.module';

const LIVE_PATH = '/api/health/live';
// Ghép lúc chạy để không có literal chuỗi kết nối trong mã.
const SECRET_URL = ['postgres:', '//app:', 'hunter2-secret', '@db.internal:5432/mail'].join('');

type Query = (text: string) => Promise<unknown>;

const apps: NestExpressApplication[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

function memoryStream(): { stream: Writable; lines: () => string[] } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(String(chunk));
      callback();
    },
  });
  return { stream, lines: () => chunks.join('').split('\n').filter(Boolean) };
}

async function start(module: new () => unknown): Promise<string> {
  const app = await NestFactory.create<NestExpressApplication>(module, { logger: false });
  apps.push(app);
  await app.listen(0, '127.0.0.1');
  return await app.getUrl();
}

// Module chỉ có controller với phụ thuộc giả; không có SessionGuard nên mọi 200 đến từ việc không đòi phiên.
function controllerModule(options: { query: Query; version?: string; timeoutMs?: number; log?: Writable }) {
  @Module({
    controllers: [HealthController],
    providers: [
      { provide: PG_POOL, useValue: { query: options.query } },
      { provide: RELEASE_VERSION, useValue: options.version },
      { provide: HEALTH_DB_TIMEOUT_MS, useValue: options.timeoutMs ?? 1_000 },
      { provide: HEALTH_LOGGER, useValue: createLogger({ stream: options.log ?? memoryStream().stream }) },
    ],
  })
  class TestModule {}
  return TestModule;
}

describe('GET /api/health/live', () => {
  it('SPEC-1/AC-110: không phiên, DB kết nối được thì 200 với đúng hai trường status và version', async () => {
    const query = vi.fn<Query>().mockResolvedValue({ rows: [{ ok: 1 }] });
    const url = await start(controllerModule({ query, version: 'abc123def' }));

    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ status: 'ok', version: 'abc123def' });
    expect(Object.keys(body).sort()).toEqual(['status', 'version']);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('SPEC-1/AC-110: DB không kết nối được thì 503 chỉ có status unavailable; reference ID chỉ ghi log, không lộ chuỗi kết nối hay lỗi DB', async () => {
    const log = memoryStream();
    const query = vi.fn<Query>().mockRejectedValue(new Error(`connect ECONNREFUSED ${SECRET_URL}`));
    const url = await start(controllerModule({ query, version: 'abc123def', log: log.stream }));

    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ status: 'unavailable' });
    expect(text).not.toContain('abc123def');
    const entries = log.lines().map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.referenceId).toMatch(REFERENCE_ID_PATTERN);
    expect(entries[0]?.route).toBe(`GET ${LIVE_PATH}`);
    expect(text).not.toContain(String(entries[0]?.referenceId));
    expect(log.lines().join('\n')).not.toContain('hunter2-secret');
    expect(log.lines().join('\n')).not.toContain('ECONNREFUSED');
  });

  it('SPEC-1/AC-110: DB treo thì quá timeout ngắn trả 503, không chờ mãi', async () => {
    const query = vi.fn<Query>().mockReturnValue(new Promise(() => {}));
    const url = await start(controllerModule({ query, version: 'abc123def', timeoutMs: 30 }));

    const startedAt = performance.now();
    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable' });
    expect(performance.now() - startedAt).toBeLessThan(1_000);
  });

  it.each([undefined, '', '   '])(
    'SPEC-1/AC-110: thiếu RELEASE_VERSION (%j) thì không báo bản nào: 503, không trả version rỗng',
    async (version) => {
      const query = vi.fn<Query>().mockResolvedValue({ rows: [{ ok: 1 }] });
      const url = await start(controllerModule({ query, version }));

      const response = await fetch(`${url}${LIVE_PATH}`);

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: 'unavailable' });
    },
  );

  it('SPEC-1/AC-110: HealthModule nối pool dùng chung và đọc version từ biến RELEASE_VERSION', async () => {
    vi.stubEnv('RELEASE_VERSION', 'sha-from-env');
    const query = vi.fn<Query>().mockResolvedValue({ rows: [{ ok: 1 }] });

    @Global()
    @Module({ providers: [{ provide: PG_POOL, useValue: { query } }], exports: [PG_POOL] })
    class FakeDbModule {}

    @Module({ imports: [FakeDbModule, HealthModule] })
    class RootModule {}

    const url = await start(RootModule);
    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', version: 'sha-from-env' });
  });
});
