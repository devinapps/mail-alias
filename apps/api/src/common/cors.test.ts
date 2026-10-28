import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { configureCors } from './cors';

const WEB_ORIGIN = 'https://staging.app.invalid';
const EVIL = 'https://evil.example';

@Controller()
class ProbeController {
  @Get('ping')
  ping() {
    return { ok: true };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

const apps: NestExpressApplication[] = [];

async function start(webOrigin: unknown): Promise<string> {
  const app = await NestFactory.create<NestExpressApplication>(ProbeModule, { logger: false });
  configureCors(app, { webOrigin: webOrigin as string });
  await app.listen(0, '127.0.0.1');
  apps.push(app);
  return `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

type Headers = Record<string, string | string[] | undefined>;

// fetch của Node không cho đặt Origin tùy ý; dùng node:http để gửi đúng giá trị thô.
function send(base: string, method: 'GET' | 'OPTIONS', origin: string | undefined) {
  const headers: Record<string, string> = {};
  if (origin !== undefined) headers.origin = origin;
  if (method === 'OPTIONS') {
    headers['access-control-request-method'] = 'POST';
    headers['access-control-request-headers'] = 'content-type';
  }
  return new Promise<{ status: number; headers: Headers }>((resolve, reject) => {
    const req = request(new URL('/ping', base), { method, headers }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

function expectNoCorsGrant(headers: Headers) {
  expect(headers['access-control-allow-origin']).toBeUndefined();
  expect(headers['access-control-allow-credentials']).toBeUndefined();
  expect(headers['access-control-allow-methods']).toBeUndefined();
  expect(headers['access-control-allow-headers']).toBeUndefined();
}

// Origin gần giống origin của môi trường: so khớp phải chính xác từng ký tự
// (khoảng trắng cuối giá trị header đã bị bộ phân tích HTTP cắt trước khi tới mã nên không có ở đây).
const NEAR_MISSES = [
  'http://staging.app.invalid', // lệch scheme
  'https://staging.app.invalid:8443', // lệch cổng
  'https://staging.app.invalid.evil.example', // origin thật là tiền tố
  'https://evil.staging.app.invalid', // origin thật là hậu tố
  'https://xstaging.app.invalid',
  'https://staging.app.invalid/', // dấu / ở cuối
  'https://STAGING.app.invalid',
  'null',
  '*',
  '',
];

describe('CORS chỉ nhận origin web của môi trường (SPEC-4/R-13)', () => {
  it('SPEC-4/AC-40 preflight từ https://evil.example không có allow-origin', async () => {
    const base = await start(WEB_ORIGIN);
    const { headers } = await send(base, 'OPTIONS', EVIL);
    expectNoCorsGrant(headers);
  });

  it('SPEC-4/AC-40 request thật từ https://evil.example không có allow-origin', async () => {
    const base = await start(WEB_ORIGIN);
    const { headers } = await send(base, 'GET', EVIL);
    expectNoCorsGrant(headers);
  });

  it('SPEC-4/AC-40 đối chứng dương: origin của môi trường được allow-origin đúng nguyên văn, cả preflight và request thật', async () => {
    const base = await start(WEB_ORIGIN);
    const preflight = await send(base, 'OPTIONS', WEB_ORIGIN);
    expect(preflight.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
    const real = await send(base, 'GET', WEB_ORIGIN);
    expect(real.status).toBe(200);
    expect(real.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
  });

  it.each(NEAR_MISSES)('SPEC-4/AC-40 origin gần giống %j bị từ chối ở preflight và request thật', async (origin) => {
    const base = await start(WEB_ORIGIN);
    expectNoCorsGrant((await send(base, 'OPTIONS', origin)).headers);
    expectNoCorsGrant((await send(base, 'GET', origin)).headers);
  });

  it('SPEC-4/AC-40 request không có Origin không nhận header CORS nào', async () => {
    const base = await start(WEB_ORIGIN);
    expectNoCorsGrant((await send(base, 'GET', undefined)).headers);
  });

  it('SPEC-4/AC-40 phản hồi phụ thuộc Origin nên có Vary: Origin cả khi từ chối', async () => {
    const base = await start(WEB_ORIGIN);
    for (const origin of [WEB_ORIGIN, EVIL]) {
      const { headers } = await send(base, 'GET', origin);
      expect(String(headers.vary).toLowerCase()).toContain('origin');
    }
  });

  // Cấu hình không dùng được thì từ chối tất cả: không "*", không phản chiếu Origin của request.
  it.each([undefined, null, '', ' ', '*', 'null', 'https://staging.app.invalid/', 'staging.app.invalid', 42, ['https://staging.app.invalid']])(
    'SPEC-4/AC-40 fail-closed: cấu hình origin %j thì không origin nào nhận allow-origin',
    async (config) => {
      const base = await start(config);
      // Cả chính giá trị cấu hình lỗi gửi làm Origin cũng không được nhận.
      for (const origin of [EVIL, 'null', '*', WEB_ORIGIN, `${WEB_ORIGIN}/`, typeof config === 'string' ? config : undefined, undefined]) {
        expectNoCorsGrant((await send(base, 'OPTIONS', origin)).headers);
        expectNoCorsGrant((await send(base, 'GET', origin)).headers);
      }
    },
  );
});
