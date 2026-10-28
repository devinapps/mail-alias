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

// Pool giả có sức chứa hữu hạn: connect() báo cạn khi mọi kết nối đang bị giữ, release(x) ghi lại đối số
// (true hoặc lỗi = hủy kết nối, rỗng = trả về pool) và ném lỗi nếu trả hai lần như pg.
function fakePool(query: Query, capacity = 2) {
  let busy = 0;
  const releases: unknown[] = [];
  return {
    pool: {
      connect: async () => {
        if (busy >= capacity) throw new Error('pool cạn');
        busy += 1;
        let released = false;
        return {
          query,
          release: (destroy?: unknown) => {
            if (released) throw new Error('release hai lần');
            released = true;
            busy -= 1;
            releases.push(destroy);
          },
        };
      },
    },
    releases,
    busy: () => busy,
  };
}

const apps: NestExpressApplication[] = [];

afterEach(async () => {
  vi.useRealTimers();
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
function controllerModule(options: {
  query: Query;
  version?: string;
  timeoutMs?: number;
  log?: Writable;
  pool?: unknown;
}) {
  @Module({
    controllers: [HealthController],
    providers: [
      { provide: PG_POOL, useValue: options.pool ?? fakePool(options.query).pool },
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
    @Module({ providers: [{ provide: PG_POOL, useValue: fakePool(query).pool }], exports: [PG_POOL] })
    class FakeDbModule {}

    @Module({ imports: [FakeDbModule, HealthModule] })
    class RootModule {}

    const url = await start(RootModule);
    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', version: 'sha-from-env' });
  });
});

function logEntries(log: { lines: () => string[] }): Array<Record<string, unknown>> {
  return log.lines().map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('GET /api/health/live: nguyên nhân 503 trong log', () => {
  const MSG_VERSION = 'health check failed: RELEASE_VERSION missing';
  const MSG_TIMEOUT = 'health check failed: database timeout';
  const MSG_DB_ERROR = 'health check failed: database error';

  async function failingCall(options: { query: Query; version?: string; timeoutMs?: number }) {
    const log = memoryStream();
    const url = await start(controllerModule({ ...options, log: log.stream }));
    const response = await fetch(`${url}${LIVE_PATH}`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable' });
    const entries = logEntries(log);
    expect(entries).toHaveLength(1);
    expect(log.lines().join('\n')).not.toContain('hunter2-secret');
    return entries[0];
  }

  it('SPEC-1/AC-110: log msg riêng khi thiếu RELEASE_VERSION', async () => {
    const query = vi.fn<Query>().mockResolvedValue({ rows: [] });
    const entry = await failingCall({ query, version: undefined });
    expect(entry?.msg).toBe(MSG_VERSION);
    expect(query).not.toHaveBeenCalled();
  });

  it('SPEC-1/AC-110: log msg riêng khi DB quá timeout', async () => {
    const query = vi.fn<Query>().mockReturnValue(new Promise(() => {}));
    const entry = await failingCall({ query, version: 'v1', timeoutMs: 20 });
    expect(entry?.msg).toBe(MSG_TIMEOUT);
  });

  it('SPEC-1/AC-110: log msg riêng khi DB báo lỗi, không lộ chuỗi kết nối', async () => {
    const query = vi.fn<Query>().mockRejectedValue(new Error(`connect ECONNREFUSED ${SECRET_URL}`));
    const entry = await failingCall({ query, version: 'v1' });
    expect(entry?.msg).toBe(MSG_DB_ERROR);
  });

  it('SPEC-1/AC-110: không lấy được kết nối từ pool cũng là lỗi DB, không lộ thông điệp lỗi', async () => {
    const pool = { connect: () => Promise.reject(new Error(`password authentication failed ${SECRET_URL}`)) };
    const log = memoryStream();
    const url = await start(controllerModule({ query: vi.fn<Query>(), pool, version: 'v1', log: log.stream }));
    const response = await fetch(`${url}${LIVE_PATH}`);
    expect(response.status).toBe(503);
    expect(logEntries(log)[0]?.msg).toBe(MSG_DB_ERROR);
    expect(log.lines().join('\n')).not.toContain('hunter2-secret');
  });
});

describe('GET /api/health/live: kết nối pool', () => {
  const never = () => new Promise<never>(() => {});

  it('SPEC-1/AC-110: truy vấn treo quá hạn thì kết nối bị hủy (release với true), không trả lại pool', async () => {
    const fake = fakePool(never);
    const url = await start(controllerModule({ query: never, pool: fake.pool, version: 'v1', timeoutMs: 20 }));

    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(503);
    expect(fake.releases).toEqual([true]);
    expect(fake.busy()).toBe(0);
  });

  it('SPEC-1/AC-110: pool 2 kết nối không cạn sau 10 lần gọi liên tiếp với truy vấn treo', async () => {
    const fake = fakePool(never, 2);
    const url = await start(controllerModule({ query: never, pool: fake.pool, version: 'v1', timeoutMs: 10 }));

    for (let i = 0; i < 10; i += 1) {
      const response = await fetch(`${url}${LIVE_PATH}`);
      expect(response.status).toBe(503);
    }

    expect(fake.releases).toHaveLength(10);
    expect(fake.releases.every((destroy) => destroy === true)).toBe(true);
    expect(fake.busy()).toBe(0);
  });

  it('SPEC-1/AC-110: truy vấn báo lỗi thì kết nối cũng bị hủy', async () => {
    const query: Query = () => Promise.reject(new Error('boom'));
    const fake = fakePool(query);
    const url = await start(controllerModule({ query, pool: fake.pool, version: 'v1' }));

    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(503);
    expect(fake.releases).toEqual([true]);
  });

  it('SPEC-1/AC-110: truy vấn đạt thì kết nối được trả lại pool bình thường (release không đối số)', async () => {
    const query: Query = () => Promise.resolve({ rows: [] });
    const fake = fakePool(query);
    const url = await start(controllerModule({ query, pool: fake.pool, version: 'v1' }));

    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(200);
    expect(fake.releases).toEqual([undefined]);
  });

  it('SPEC-1/AC-110: connect() trả muộn sau khi đã quá hạn thì kết nối đó bị hủy ngay', async () => {
    let grant: (client: { query: Query; release: (destroy?: unknown) => void }) => void = () => {};
    const releases: unknown[] = [];
    const pool = { connect: () => new Promise((resolve) => (grant = resolve)) };
    const url = await start(controllerModule({ query: never, pool, version: 'v1', timeoutMs: 20 }));

    const response = await fetch(`${url}${LIVE_PATH}`);
    expect(response.status).toBe(503);
    grant({ query: never, release: (destroy) => releases.push(destroy) });
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(releases).toEqual([true]);
  });
});

describe('HealthController: dọn timer và lỗi muộn', () => {
  function direct(pool: unknown, version: string | undefined, timeoutMs: number) {
    const status = vi.fn();
    const controller = new HealthController(
      pool as never,
      version,
      timeoutMs,
      createLogger({ stream: memoryStream().stream }),
    );
    return { call: () => controller.live({ status }), status };
  }

  it('SPEC-1/AC-110: gọi đạt xong thì không còn timer nào', async () => {
    vi.useFakeTimers();
    const query: Query = () => Promise.resolve({ rows: [] });
    const { call } = direct(fakePool(query).pool, 'v1', 1_000);

    await expect(call()).resolves.toEqual({ status: 'ok', version: 'v1' });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('SPEC-1/AC-110: gọi lỗi DB xong thì không còn timer nào', async () => {
    vi.useFakeTimers();
    const query: Query = () => Promise.reject(new Error('boom'));
    const { call } = direct(fakePool(query).pool, 'v1', 1_000);

    await expect(call()).resolves.toEqual({ status: 'unavailable' });

    expect(vi.getTimerCount()).toBe(0);
  });

  it('SPEC-1/AC-110: gọi quá hạn xong thì không còn timer nào', async () => {
    vi.useFakeTimers();
    const { call, status } = direct(fakePool(() => new Promise<never>(() => {})).pool, 'v1', 1_000);

    const result = call();
    await vi.advanceTimersByTimeAsync(1_000);

    await expect(result).resolves.toEqual({ status: 'unavailable' });
    expect(status).toHaveBeenCalledWith(503);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('SPEC-1/AC-110: truy vấn reject sau khi đã quá hạn không gây unhandledRejection', async () => {
    vi.useFakeTimers();
    let fail: (error: Error) => void = () => {};
    const query: Query = () => new Promise((_resolve, reject) => (fail = reject));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);
    try {
      const { call } = direct(fakePool(query).pool, 'v1', 1_000);
      const result = call();
      await vi.advanceTimersByTimeAsync(1_000);
      await result;

      fail(new Error('muộn'));
      vi.useRealTimers();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }

    expect(unhandled).toEqual([]);
  });
});

describe('GET /api/health/live: giá trị version', () => {
  // Chọn: trả nguyên văn giá trị RELEASE_VERSION, kể cả khoảng trắng hai đầu; trim chỉ dùng để phát hiện giá trị rỗng.
  // Lý do: monitor và live-check so version với artifact đã qua staging (SPEC-4/DF-01), nên không được tự sửa giá trị.
  it('SPEC-1/AC-110: version hợp lệ được trả nguyên bản, không bị trim', async () => {
    const query = vi.fn<Query>().mockResolvedValue({ rows: [] });
    const url = await start(controllerModule({ query, version: ' abc ' }));

    const response = await fetch(`${url}${LIVE_PATH}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', version: ' abc ' });
  });
});
