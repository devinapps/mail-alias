import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger, REDACTED } from './logger';

function capture(): { lines: () => Record<string, unknown>[]; raw: () => string; stream: Writable } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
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
        .filter((line) => line.length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe('log JSON có cấu trúc (SPEC-4/R-17, DSN-1/RZ-93)', () => {
  it('mỗi dòng log là một JSON có route, kết quả, thời gian xử lý và reference ID', () => {
    const out = capture();
    const logger = createLogger({ stream: out.stream });

    logger.info({ route: 'GET /mail/inbox', result: 'error', durationMs: 42, referenceId: 'REF-123' }, 'request');

    const [entry] = out.lines();
    expect(entry).toMatchObject({
      route: 'GET /mail/inbox',
      result: 'error',
      durationMs: 42,
      referenceId: 'REF-123',
      msg: 'request',
    });
  });

  it('ghi ra stdout khi không truyền stream', () => {
    const written: string[] = [];
    const original = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      written.push(chunk.toString());
      return true;
    }) as typeof process.stdout.write;
    try {
      createLogger().info({ route: 'GET /x' }, 'to stdout');
    } finally {
      process.stdout.write = original;
    }
    expect(written.join('')).toContain('"route":"GET /x"');
  });

  it.each([
    ['password', { password: 'p@ss-secret-1' }, 'p@ss-secret-1'],
    ['newPassword', { newPassword: 'new-pass-2' }, 'new-pass-2'],
    ['token', { token: 'tok-abc' }, 'tok-abc'],
    ['accessToken', { accessToken: 'at-123' }, 'at-123'],
    ['refreshToken', { refreshToken: 'rt-456' }, 'rt-456'],
    ['idToken', { idToken: 'it-789' }, 'it-789'],
    ['secret', { secret: 'sec-1' }, 'sec-1'],
    ['clientSecret', { clientSecret: 'cs-2' }, 'cs-2'],
    ['privateKey', { privateKey: 'pk-3' }, 'pk-3'],
    ['authorization header', { req: { headers: { authorization: 'Bearer abc.def' } } }, 'Bearer abc.def'],
    ['cookie header', { req: { headers: { cookie: 'sid=cookie-value' } } }, 'cookie-value'],
    ['body', { body: 'nội dung thư riêng' }, 'nội dung thư riêng'],
    ['subject', { subject: 'tiêu đề thư riêng' }, 'tiêu đề thư riêng'],
    ['snippet', { snippet: 'đoạn trích thư' }, 'đoạn trích thư'],
    ['html', { html: '<p>html thư</p>' }, '<p>html thư</p>'],
    ['raw', { raw: 'raw-mime-data' }, 'raw-mime-data'],
    ['attachments', { attachments: [{ filename: 'hop-dong.pdf' }] }, 'hop-dong.pdf'],
    ['lồng một cấp', { request: { body: { password: 'nested-pass' } } }, 'nested-pass'],
    ['lồng hai cấp', { a: { b: { token: 'deep-token' } } }, 'deep-token'],
  ])('che trường nhạy cảm: %s', (_name, fields, leaked) => {
    const out = capture();
    const logger = createLogger({ stream: out.stream });

    logger.error({ route: 'POST /x', ...fields }, 'failure');

    expect(out.raw()).not.toContain(leaked);
    expect(out.raw()).toContain(REDACTED);
  });

  it('giữ nguyên các trường không nhạy cảm khi che trường nhạy cảm', () => {
    const out = capture();
    const logger = createLogger({ stream: out.stream });

    logger.info({ route: 'POST /login', result: 'ok', durationMs: 7, referenceId: 'REF-1', password: 'x' }, 'login');

    expect(out.lines()[0]).toMatchObject({ route: 'POST /login', result: 'ok', durationMs: 7, referenceId: 'REF-1' });
  });
});
