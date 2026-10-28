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

  describe('Error object (RZ-92/RZ-93): chỉ giữ type, code, status, referenceId', () => {
    function leakyError(): Error {
      const cause = new Error('cause-secret token=cause-tok');
      return Object.assign(new Error('failed for password=hunter2 to l@co.com'), {
        code: 'ECONNRESET',
        status: 502,
        referenceId: 'REF-9',
        config: { headers: { Authorization: 'Bearer cfg-secret' }, data: 'cfg-data-secret' },
        response: { status: 502, data: { error: 'resp-secret-body' } },
        cause,
      });
    }
    const LEAKS = ['hunter2', 'l@co.com', 'cause-secret', 'cause-tok', 'cfg-secret', 'cfg-data-secret', 'resp-secret-body', 'logger.test.ts', ' at '];

    it('logger.error({ err }) không ghi message, stack, config, response, cause', () => {
      const out = capture();
      createLogger({ stream: out.stream }).error({ err: leakyError(), route: 'POST /x' }, 'failed');

      for (const leaked of LEAKS) expect(out.raw()).not.toContain(leaked);
      expect(out.lines()[0]).toMatchObject({
        route: 'POST /x',
        msg: 'failed',
        err: { type: 'Error', code: 'ECONNRESET', status: 502, referenceId: 'REF-9' },
      });
      expect(Object.keys(out.lines()[0].err as object).sort()).toEqual(['code', 'referenceId', 'status', 'type']);
    });

    it('logger.error(err) không dùng err.message làm msg', () => {
      const out = capture();
      createLogger({ stream: out.stream }).error(leakyError());

      for (const leaked of LEAKS) expect(out.raw()).not.toContain(leaked);
      expect(out.lines()[0]).toMatchObject({ err: { type: 'Error', code: 'ECONNRESET' } });
    });

    it('Error lồng dưới khoá khác (error, cause trong object) cũng được rút gọn', () => {
      const out = capture();
      createLogger({ stream: out.stream }).error({ failure: { error: leakyError() }, list: [leakyError()] }, 'failed');

      for (const leaked of LEAKS) expect(out.raw()).not.toContain(leaked);
    });

    it('Error lớp con giữ tên lớp; code không an toàn bị bỏ', () => {
      class MailError extends Error {}
      const out = capture();
      createLogger({ stream: out.stream }).error(
        { err: Object.assign(new MailError('x'), { code: 'has spaces=secret-code' }) },
        'failed',
      );

      expect(out.lines()[0].err).toEqual({ type: 'MailError' });
      expect(out.raw()).not.toContain('secret-code');
    });
  });

  it.each([
    ['Authorization', 'Bearer cap-auth'],
    ['Cookie', 'sid=cap-cookie'],
    ['set-cookie', ['sid=sc-1; HttpOnly', 'other=sc-2']],
    ['x-api-key', 'xak-1'],
    ['api_key', 'ak-2'],
    ['apiKey', 'ak-3'],
    ['refresh_token', 'rt-snake'],
    ['access_token', 'at-snake'],
    ['access-token', 'at-kebab'],
    ['Password', 'cap-pass'],
    ['PASSWORD', 'upper-pass'],
    ['textBody', 'mail-text-body'],
    ['htmlBody', 'mail-html-body'],
    ['bodyText', 'mail-body-text'],
    ['message-body', 'mail-message-body'],
    ['messageBody', 'mail-message-body-2'],
    ['filename', 'ho-so-mat.pdf'],
    ['fileName', 'ho-so-mat-2.pdf'],
    ['private_key', 'pk-snake'],
    ['client_secret', 'cs-snake'],
  ])('che khoá không phân biệt hoa thường và kiểu viết: %s', (key, value) => {
    const out = capture();
    createLogger({ stream: out.stream }).error({ route: 'GET /x', req: { headers: { [key]: value, accept: 'json' } } }, 'failure');

    const [entry] = out.lines();
    expect((entry.req as { headers: Record<string, unknown> }).headers).toEqual({ [key]: REDACTED, accept: 'json' });
    for (const secret of [value].flat()) expect(out.raw()).not.toContain(secret);
  });

  function nest(depth: number, leaf: Record<string, unknown>): Record<string, unknown> {
    let node = leaf;
    for (let level = depth - 1; level >= 0; level--) node = { [`l${level}`]: node };
    return node;
  }

  it.each([5, 6, 10])('che mật khẩu ở độ sâu %i', (depth) => {
    const out = capture();
    createLogger({ stream: out.stream }).error(nest(depth, { password: `deep-pass-${depth}`, keep: 'ok' }), 'failure');

    expect(out.raw()).not.toContain(`deep-pass-${depth}`);
    let node = out.lines()[0] as Record<string, unknown>;
    for (let level = 0; level < depth; level++) node = node[`l${level}`] as Record<string, unknown>;
    expect(node).toEqual({ password: REDACTED, keep: 'ok' });
  });

  it('che trường trong mảng object, kể cả mảng lồng mảng', () => {
    const out = capture();
    createLogger({ stream: out.stream }).error(
      {
        items: [{ password: 'arr-pass-1', n: 1 }, { ok: true, token: 'arr-tok-2' }],
        grid: [[{ secret: 'arr-sec-3' }]],
        wrap: nest(6, { list: [{ password: 'arr-pass-4' }] }),
      },
      'failure',
    );

    expect(out.raw()).not.toMatch(/arr-pass-1|arr-tok-2|arr-sec-3|arr-pass-4/);
    expect(out.lines()[0]).toMatchObject({
      items: [{ password: REDACTED, n: 1 }, { ok: true, token: REDACTED }],
      grid: [[{ secret: REDACTED }]],
    });
  });

  it('che Bearer token trong chuỗi msg', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info('gọi API với Authorization: Bearer abc.def-ghi_jkl');

    expect(out.raw()).not.toContain('abc.def-ghi_jkl');
    expect(out.lines()[0].msg).toBe('gọi API với Authorization: Bearer [REDACTED]');
  });

  it('che token=... trong chuỗi msg', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info('refresh lỗi token=msg-tok-1 password=msg-pw-2 thử lại');

    expect(out.raw()).not.toMatch(/msg-tok-1|msg-pw-2/);
    expect(out.lines()[0].msg).toBe('refresh lỗi token=[REDACTED] password=[REDACTED] thử lại');
  });

  it('che tham số định dạng của msg', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info('gọi %s', '/cb?access_token=fmt-tok');

    expect(out.raw()).not.toContain('fmt-tok');
  });

  it('che code và token trong URL, giữ phần còn lại', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info({ url: '/cb?code=OAUTHCODE&token=URLTOK&state=ok' }, 'callback');

    expect(out.raw()).not.toMatch(/OAUTHCODE|URLTOK/);
    expect(out.lines()[0].url).toBe('/cb?code=[REDACTED]&token=[REDACTED]&state=ok');
  });

  it('che mật khẩu trong userinfo của URL', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info({ target: 'postgres://app:db-pw-1@db:5432/mail' }, 'connect');

    expect(out.raw()).not.toContain('db-pw-1');
    expect(out.lines()[0].target).toBe('postgres://[REDACTED]@db:5432/mail');
  });

  it('che Buffer (nội dung nhị phân của thư) dưới khoá bất kỳ', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info({ payload: Buffer.from('mime-secret-bytes') }, 'got');

    expect(out.raw()).not.toMatch(/mime-secret-bytes|"data":\[/);
  });

  it('che bindings của child logger', () => {
    const out = capture();
    createLogger({ stream: out.stream })
      .child({ password: 'child-pw', scope: 'auth', deep: nest(6, { token: 'child-deep-tok' }) })
      .child({ secret: 'grandchild-sec', step: 2 })
      .info('x');

    expect(out.raw()).not.toMatch(/child-pw|child-deep-tok|grandchild-sec/);
    expect(out.lines()[0]).toMatchObject({ scope: 'auth', step: 2, password: REDACTED, secret: REDACTED });
  });

  it('object vòng tham chiếu không treo và vẫn che bí mật sâu bên trong', () => {
    const root: Record<string, unknown> = { name: 'root' };
    const deep: Record<string, unknown> = { password: 'cyc-pw', back: root };
    root.l1 = { l2: { l3: { l4: { l5: deep } } } };
    root.self = root;
    const out = capture();

    createLogger({ stream: out.stream }).error(root, 'cycle');

    expect(out.raw()).not.toContain('cyc-pw');
    expect(out.lines()[0]).toMatchObject({ name: 'root', self: '[Circular]' });
  });

  it('cấu trúc lồng quá sâu không làm tràn stack và không lộ bí mật', () => {
    const out = capture();
    createLogger({ stream: out.stream }).error(nest(5000, { password: 'abyss-pw' }), 'abyss');

    expect(out.raw()).not.toContain('abyss-pw');
  });

  it('giữ nguyên trường không nhạy cảm, kể cả lồng sâu, mảng, số, boolean, null', () => {
    const out = capture();
    createLogger({ stream: out.stream }).info(
      {
        route: 'GET /mail/inbox',
        result: 'ok',
        durationMs: 12,
        referenceId: 'REF-77',
        meta: { page: 2, flags: [true, false, null], nested: { a: { b: { c: { d: { e: 'visible' } } } } } },
        when: new Date('2026-01-02T03:04:05.000Z'),
      },
      'done',
    );

    const [entry] = out.lines();
    expect(entry).toMatchObject({
      level: 30,
      msg: 'done',
      route: 'GET /mail/inbox',
      result: 'ok',
      durationMs: 12,
      referenceId: 'REF-77',
      meta: { page: 2, flags: [true, false, null], nested: { a: { b: { c: { d: { e: 'visible' } } } } } },
      when: '2026-01-02T03:04:05.000Z',
    });
    expect(typeof entry.time).toBe('number');
    expect(out.raw()).not.toContain(REDACTED);
  });
});
