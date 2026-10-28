import 'reflect-metadata';
import { Body, Controller, Get, HttpException, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IsInt, IsString, Min } from 'class-validator';
import { Readable, Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { createLogger } from '../logging/logger';
import { AppError, ErrorCode, STANDARD_MESSAGE, errorCodeForStatus } from './error-codes';
import { HttpExceptionFilter, configureHttp } from './http-exception.filter';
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

  // Lỗi kiểu axios/Gaxios của Google: object thường có `status`, không phải lỗi của body-parser.
  @Get('axios')
  axios(): never {
    throw { status: 401, message: 'invalid_grant refresh_token=abc', response: { status: 401 } };
  }

  @Get('error-404')
  error404(): never {
    throw Object.assign(new Error('not found upstream'), { status: 404 });
  }

  @Get('teapot')
  teapot(): never {
    throw new HttpException('tea', 418);
  }

  @Get('custom-response')
  customResponse(): never {
    throw new HttpException({ secret: 'LEAK-ME', details: { internal: 'LEAK-ME-TOO' }, code: 'LEAK_CODE' }, 400);
  }

  @Get('app-error')
  appError(): never {
    throw new AppError('CURRENT_PASSWORD_INCORRECT', 400, { rules: ['min_length'] });
  }

  @Get('app-error-plain')
  appErrorPlain(): never {
    throw new AppError('SOMETHING_STABLE', 409);
  }

  @Get('app-error-secret')
  appErrorSecret(): never {
    throw new AppError('WITH_DETAILS', 400, { hint: 'DETAIL-MARKER-12345' });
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
    expect(errorCodeForStatus(418)).toBe(ErrorCode.BAD_REQUEST);
    expect(STANDARD_MESSAGE).toBe('Đã xảy ra lỗi.');
  });

  it('DSN-1/RZ-93: mọi trạng thái 400-499 ngoài bảng rơi về BAD_REQUEST, 500 trở lên và giá trị ngoài miền rơi về INTERNAL_ERROR', () => {
    expect([405, 408, 410, 415, 418, 451, 499].map(errorCodeForStatus)).toEqual(Array(7).fill('BAD_REQUEST'));
    expect([500, 501, 502, 504, 599].map(errorCodeForStatus)).toEqual(Array(5).fill('INTERNAL_ERROR'));
    expect([200, 302, 399, 600, NaN].map(errorCodeForStatus)).toEqual(Array(5).fill('INTERNAL_ERROR'));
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

  it('SPEC-4/AC-47: ValidationPipe cấm trường thừa (mass-assignment): thêm role trả 400 chuẩn, không âm thầm bỏ trường', async () => {
    const { base, log } = await startApp();
    const response = await post(base, '/things', '{"name":"a","quantity":2,"role":"admin"}');
    const text = await response.text();
    const body = JSON.parse(text);
    expect(response.status).toBe(400);
    expect(body).toEqual({
      code: 'BAD_REQUEST',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
    });
    expect(text).not.toMatch(/role|should not exist|property/);
    expect(log.lines()).toEqual([expect.objectContaining({ route: 'POST /things', status: 400, code: 'BAD_REQUEST' })]);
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

describe('exception filter: tin cậy trạng thái, mã lỗi và lỗi do ứng dụng viết', () => {
  async function standardBody(base: string, path: string) {
    const response = await fetch(`${base}${path}`);
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) };
  }

  it('DSN-1/RZ-93: object thường có status 401 (kiểu lỗi axios của Google) thành 500 INTERNAL_ERROR, không mượn trạng thái', async () => {
    const { base, log } = await startApp();
    const { status, body, text } = await standardBody(base, '/axios');
    expect(status).toBe(500);
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(text).not.toMatch(/invalid_grant|refresh_token/);
    expect(log.lines()).toEqual([expect.objectContaining({ status: 500, code: 'INTERNAL_ERROR' })]);
  });

  it('DSN-1/RZ-93: Error thường có .status = 404 thành 500 INTERNAL_ERROR', async () => {
    const { base } = await startApp();
    const { status, body } = await standardBody(base, '/error-404');
    expect(status).toBe(500);
    expect(body.code).toBe('INTERNAL_ERROR');
  });

  it('DSN-1/RZ-93: lỗi của body-parser vẫn giữ trạng thái: JSON hỏng 400, quá giới hạn 413, charset lạ 415, encoding lạ 415', async () => {
    const { base } = await startApp(100);
    expect((await post(base, '/echo', '{"a":')).status).toBe(400);
    expect((await post(base, '/echo', jsonOfSize(101))).status).toBe(413);
    const charset = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=iso-8859-1' },
      body: '{"a":1}',
    });
    expect(charset.status).toBe(415);
    expect((await charset.json()).code).toBe('BAD_REQUEST');
    const encoding = await fetch(`${base}/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-encoding': 'x-unknown' },
      body: '{"a":1}',
    });
    expect(encoding.status).toBe(415);
    expect((await encoding.json()).code).toBe('BAD_REQUEST');
  });

  it('DSN-1/RZ-93: HttpException 418 giữ trạng thái và mang mã BAD_REQUEST, không INTERNAL_ERROR', async () => {
    const { base } = await startApp();
    const { status, body } = await standardBody(base, '/teapot');
    expect(status).toBe(418);
    expect(body.code).toBe('BAD_REQUEST');
  });

  it('DSN-1/RZ-93: AppError đưa code và details do ứng dụng viết vào thân, cùng message và referenceId, không trường nào khác', async () => {
    const { base, log } = await startApp();
    const { status, body } = await standardBody(base, '/app-error');
    expect(status).toBe(400);
    expect(body).toEqual({
      code: 'CURRENT_PASSWORD_INCORRECT',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
      details: { rules: ['min_length'] },
    });
    expect(log.lines()).toEqual([
      expect.objectContaining({ status: 400, code: 'CURRENT_PASSWORD_INCORRECT', referenceId: body.referenceId }),
    ]);
  });

  it('DSN-1/RZ-93: AppError không có details thì thân không có khoá details', async () => {
    const { base } = await startApp();
    const { status, body } = await standardBody(base, '/app-error-plain');
    expect(status).toBe(409);
    expect(Object.keys(body).sort()).toEqual(['code', 'message', 'referenceId']);
    expect(body.code).toBe('SOMETHING_STABLE');
  });

  it('DSN-1/RZ-93: dòng log không bao giờ chứa details của AppError', async () => {
    const { base, log } = await startApp();
    const { body } = await standardBody(base, '/app-error-secret');
    expect(body.details).toEqual({ hint: 'DETAIL-MARKER-12345' });
    expect(log.raw()).not.toContain('DETAIL-MARKER-12345');
    expect(log.raw()).not.toContain('details');
  });

  it('DSN-1/RZ-93: HttpException thường với response tuỳ ý không rò details, code hay trường nào vào thân', async () => {
    const { base, log } = await startApp();
    const { status, body, text } = await standardBody(base, '/custom-response');
    expect(status).toBe(400);
    expect(body).toEqual({
      code: 'BAD_REQUEST',
      message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
      referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
    });
    expect(text).not.toMatch(/LEAK/);
    expect(log.raw()).not.toMatch(/LEAK/);
  });

  it('DSN-1/RZ-93: route trong log bị cắt còn 200 ký tự đường dẫn', async () => {
    const { base, log } = await startApp();
    await fetch(`${base}/${'a'.repeat(3000)}?token=abc123`);
    const route = String(log.lines()[0].route);
    expect(route).toBe(`GET /${'a'.repeat(199)}`);
    expect(route.length).toBe('GET '.length + 200);
  });

  // Gọi thẳng bộ lọc với host giả: không phụ thuộc cách Nest bọc lỗi trước khi tới bộ lọc.
  function callFilter(exception: unknown, headersSent = false) {
    const lines: string[] = [];
    const logger = createLogger({ stream: new Writable({ write: (chunk, _e, done) => (lines.push(String(chunk)), done()) }) });
    const sent: { status?: number; body?: Record<string, unknown> } = {};
    const response = {
      headersSent,
      status(code: number) {
        sent.status = code;
        return { json: (body: Record<string, unknown>) => void (sent.body = body) };
      },
    };
    const request = { method: 'GET', originalUrl: '/x' };
    const host = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }) };
    new HttpExceptionFilter(logger).catch(exception, host as never);
    return { sent, lines };
  }

  it('DSN-1/RZ-93: response đã gửi header thì bộ lọc ghi log nhưng không gọi response.status/json nữa', () => {
    const { sent, lines } = callFilter(new Error('late'), true);
    expect(sent).toEqual({});
    expect(lines).toHaveLength(1);
  });

  it('DSN-1/RZ-93: bộ lọc nhận lỗi có getter status ném lỗi hoặc Proxy ném lỗi vẫn trả 500 chuẩn và không ném ra ngoài', () => {
    const throwing = () => {
      throw new Error('boom');
    };
    const getterError = Object.defineProperty(new Error('x'), 'status', { get: throwing });
    const getterPlain = Object.defineProperty({}, 'status', { get: throwing });
    const proxy = new Proxy({}, { get: throwing, has: throwing, getPrototypeOf: throwing, ownKeys: throwing, getOwnPropertyDescriptor: throwing });
    for (const exception of [getterError, getterPlain, proxy]) {
      const { sent, lines } = callFilter(exception);
      expect(sent.status).toBe(500);
      expect(sent.body).toEqual({
        code: 'INTERNAL_ERROR',
        message: `Đã xảy ra lỗi. Mã tham chiếu: ${sent.body?.referenceId}`,
        referenceId: expect.stringMatching(REFERENCE_ID_PATTERN),
      });
      expect(lines).toHaveLength(1);
    }
  });

  it('SPEC-4/AC-48: body chunked (không Content-Length) đúng bằng giới hạn được nhận, vượt 1 byte trả 413', async () => {
    const { base } = await startApp(100);
    const chunked = (text: string) => {
      const bytes = Buffer.from(text);
      const stream = Readable.toWeb(Readable.from([bytes.subarray(0, 10), bytes.subarray(10)])) as ReadableStream;
      return fetch(`${base}/echo`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: stream,
        duplex: 'half',
      } as RequestInit);
    };
    const ok = await chunked(jsonOfSize(100));
    expect(ok.status).toBe(201);
    expect(await ok.json()).toEqual({ received: 100 });
    const tooLarge = await chunked(jsonOfSize(101));
    expect(tooLarge.status).toBe(413);
    expect((await tooLarge.json()).code).toBe('PAYLOAD_TOO_LARGE');
  });
});
