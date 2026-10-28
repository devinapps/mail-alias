import 'reflect-metadata';
import { Body, Controller, Get, HttpException, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IsInt, IsString, Min } from 'class-validator';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '../logging/logger';
import { ErrorCode, STANDARD_MESSAGE, errorCodeForStatus } from './error-codes';
import { configureHttp } from './http-exception.filter';
import { REFERENCE_ID_PATTERN, generateReferenceId } from './reference-id';

class CreateThingDto {
  @IsString()
  name!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

const GOOGLE_BODY = { error: { code: 403, message: 'insufficientPermissions', errors: [{ reason: 'insufficientPermissions' }] } };

@Controller()
class ProbeController {
  @Post('echo')
  echo(@Body() body: unknown) {
    return { received: JSON.stringify(body).length };
  }

  @Post('things')
  create(@Body() dto: CreateThingDto) {
    return dto;
  }

  @Get('boom')
  boom(): never {
    throw new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2 at /srv/app/dist/db.js:42');
  }

  @Get('google')
  google(): never {
    throw new HttpException(GOOGLE_BODY, 403);
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

function logCapture() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(String(chunk));
      done();
    },
  });
  return {
    stream,
    raw: () => chunks.join(''),
    lines: () =>
      chunks
        .join('')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
  };
}

const open: NestExpressApplication[] = [];

async function startApp(bodyLimitBytes = 1_048_576) {
  const log = logCapture();
  const app = await NestFactory.create<NestExpressApplication>(ProbeModule, { bodyParser: false, logger: false });
  configureHttp(app, { bodyLimitBytes, logger: createLogger({ stream: log.stream }) });
  await app.listen(0, '127.0.0.1');
  open.push(app);
  return { base: await app.getUrl(), log };
}

afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.close()));
});

function post(base: string, path: string, body: string) {
  return fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
}

// Thân JSON hợp lệ có đúng `size` byte.
function jsonOfSize(size: number): string {
  const overhead = '{"a":""}'.length;
  return `{"a":"${'x'.repeat(size - overhead)}"}`;
}

const STACK_OR_INTERNALS = /SyntaxError|Unexpected|node_modules|\.js:\d+|\bat\s+\S+\s+\(|stack/i;

describe('reference ID và mã lỗi chung', () => {
  it('DSN-1/RZ-93: generateReferenceId trả chuỗi 16 ký tự hex in hoa, mỗi lần một giá trị khác', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateReferenceId()));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(REFERENCE_ID_PATTERN);
    expect(REFERENCE_ID_PATTERN.source).toBe('^[0-9A-F]{16}$');
  });

  it('DSN-1/RZ-93: mã lỗi chung theo trạng thái HTTP, trạng thái lạ rơi về INTERNAL_ERROR', () => {
    expect([400, 401, 403, 404, 409, 413, 422, 429, 500, 503].map(errorCodeForStatus)).toEqual([
      'BAD_REQUEST',
      'UNAUTHORIZED',
      'FORBIDDEN',
      'NOT_FOUND',
      'CONFLICT',
      'PAYLOAD_TOO_LARGE',
      'UNPROCESSABLE_ENTITY',
      'TOO_MANY_REQUESTS',
      'INTERNAL_ERROR',
      'SERVICE_UNAVAILABLE',
    ]);
    expect(errorCodeForStatus(418)).toBe(ErrorCode.INTERNAL_ERROR);
    expect(STANDARD_MESSAGE).toBe('Đã xảy ra lỗi.');
  });
});

describe('exception filter toàn cục', () => {
  it('SPEC-4/AC-47: body JSON sai định dạng trả 400 với thông báo chuẩn có reference ID, không stack trace', async () => {
    const { base, log } = await startApp();

    const response = await post(base, '/echo', '{"a":');
    const text = await response.text();
    const body = JSON.parse(text);

    expect(response.status).toBe(400);
    expect(body).toEqual({
      code: 'BAD_REQUEST',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
    });
    expect(text).not.toMatch(STACK_OR_INTERNALS);

    const lines = log.lines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ route: 'POST /echo', result: 'error', referenceId: body.referenceId, status: 400, code: 'BAD_REQUEST' });
    expect(typeof lines[0].durationMs).toBe('number');
    expect(lines[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(log.raw()).not.toMatch(STACK_OR_INTERNALS);
  });

  it('SPEC-4/AC-47: ValidationPipe toàn cục, DTO sai định dạng trả 400 cùng thông báo chuẩn, không lộ thông báo của class-validator', async () => {
    const { base, log } = await startApp();

    const response = await post(base, '/things', '{"name":7,"quantity":0}');
    const text = await response.text();
    const body = JSON.parse(text);

    expect(response.status).toBe(400);
    expect(body).toEqual({
      code: 'BAD_REQUEST',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
    });
    expect(text).not.toMatch(/must be|should not|quantity|name/);
    expect(log.lines()).toEqual([
      expect.objectContaining({ route: 'POST /things', result: 'error', referenceId: body.referenceId, status: 400 }),
    ]);
  });

  it('SPEC-4/AC-47: ValidationPipe nhận DTO hợp lệ', async () => {
    const { base, log } = await startApp();

    const response = await post(base, '/things', '{"name":"a","quantity":2}');

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ name: 'a', quantity: 2 });
    expect(log.raw()).toBe('');
  });

  it('SPEC-4/AC-48: giới hạn body trong cấu hình là 1 MB, body 1 048 577 byte trả 413 với thông báo chuẩn có reference ID', async () => {
    const { base, log } = await startApp(1_048_576);

    const response = await post(base, '/echo', jsonOfSize(1_048_577));
    const text = await response.text();
    const body = JSON.parse(text);

    expect(response.status).toBe(413);
    expect(body).toEqual({
      code: 'PAYLOAD_TOO_LARGE',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
    });
    expect(text).not.toMatch(/entity|limit|1048/i);
    expect(log.lines()).toEqual([
      expect.objectContaining({ route: 'POST /echo', result: 'error', referenceId: body.referenceId, status: 413, code: 'PAYLOAD_TOO_LARGE' }),
    ]);
  });

  it('SPEC-4/AC-48: body đúng 1 048 576 byte (bằng giới hạn) vẫn được nhận', async () => {
    const { base } = await startApp(1_048_576);

    const response = await post(base, '/echo', jsonOfSize(1_048_576));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ received: 1_048_576 });
  });

  it('SPEC-4/AC-48: giới hạn lấy từ cấu hình chứ không phải hằng số: giới hạn 100 byte, body 100 byte nhận, 101 byte trả 413', async () => {
    const { base } = await startApp(100);

    expect((await post(base, '/echo', jsonOfSize(100))).status).toBe(201);
    expect((await post(base, '/echo', jsonOfSize(101))).status).toBe(413);
  });

  it('DSN-1/RZ-93: lỗi bất ngờ trả 500 INTERNAL_ERROR, không message, đường dẫn hay bí mật trong body và log; reference ID có đúng một dòng log', async () => {
    const { base, log } = await startApp();

    const response = await fetch(`${base}/boom`);
    const text = await response.text();
    const body = JSON.parse(text);

    expect(response.status).toBe(500);
    expect(body).toEqual({
      code: 'INTERNAL_ERROR',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
    });
    for (const secret of ['ECONNREFUSED', '10.0.0.5', 'hunter2', '/srv/app', 'db.js']) {
      expect(text).not.toContain(secret);
      expect(log.raw()).not.toContain(secret);
    }
    const lines = log.lines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ route: 'GET /boom', result: 'error', referenceId: body.referenceId, status: 500, code: 'INTERNAL_ERROR' });
    expect(lines[0].err).toEqual({ type: 'Error' });
  });

  it('DSN-1/RZ-93: lỗi thô của Google không vào body lẫn log, chỉ còn trạng thái, mã chung và reference ID', async () => {
    const { base, log } = await startApp();

    const response = await fetch(`${base}/google`);
    const text = await response.text();
    const body = JSON.parse(text);

    expect(response.status).toBe(403);
    expect(body).toEqual({
      code: 'FORBIDDEN',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
    });
    expect(text).not.toContain('insufficientPermissions');
    expect(log.raw()).not.toContain('insufficientPermissions');
    expect(log.lines()).toEqual([
      expect.objectContaining({ route: 'GET /google', status: 403, code: 'FORBIDDEN', referenceId: body.referenceId }),
    ]);
  });

  it('DSN-1/RZ-93: route không tồn tại trả 404 NOT_FOUND với thông báo chuẩn, không lộ "Cannot GET"', async () => {
    const { base } = await startApp();

    const response = await fetch(`${base}/khong-co?token=abc123`);
    const text = await response.text();
    const body = JSON.parse(text);

    expect(response.status).toBe(404);
    expect(body.code).toBe('NOT_FOUND');
    expect(text).not.toContain('Cannot GET');
  });

  it('DSN-1/RZ-93: query string không vào route của dòng log', async () => {
    const { base, log } = await startApp();

    await fetch(`${base}/khong-co?token=abc123`);

    expect(log.lines()[0].route).toBe('GET /khong-co');
    expect(log.raw()).not.toContain('abc123');
  });

  it('DSN-1/RZ-93: reference ID của hai lỗi liên tiếp khác nhau và mỗi cái khớp đúng một dòng log', async () => {
    const { base, log } = await startApp();

    const first = await (await fetch(`${base}/boom`)).json();
    const second = await (await fetch(`${base}/boom`)).json();

    expect(first.referenceId).not.toBe(second.referenceId);
    expect(log.lines().map((line) => line.referenceId)).toEqual([first.referenceId, second.referenceId]);
  });
});
