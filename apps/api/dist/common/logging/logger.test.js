"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_stream_1 = require("node:stream");
const vitest_1 = require("vitest");
const logger_1 = require("./logger");
function capture() {
    const chunks = [];
    const stream = new node_stream_1.Writable({
        write(chunk, _encoding, done) {
            chunks.push(chunk.toString());
            done();
        },
    });
    return {
        stream,
        raw: () => chunks.join(''),
        lines: () => chunks
            .join('')
            .split('\n')
            .filter((line) => line.length > 0)
            .map((line) => JSON.parse(line)),
    };
}
(0, vitest_1.describe)('log JSON có cấu trúc (SPEC-4/R-17, DSN-1/RZ-93)', () => {
    (0, vitest_1.it)('mỗi dòng log là một JSON có route, kết quả, thời gian xử lý và reference ID', () => {
        const out = capture();
        const logger = (0, logger_1.createLogger)({ stream: out.stream });
        logger.info({ route: 'GET /mail/inbox', result: 'error', durationMs: 42, referenceId: 'REF-123' }, 'request');
        const [entry] = out.lines();
        (0, vitest_1.expect)(entry).toMatchObject({
            route: 'GET /mail/inbox',
            result: 'error',
            durationMs: 42,
            referenceId: 'REF-123',
            msg: 'request',
        });
    });
    (0, vitest_1.it)('ghi ra stdout khi không truyền stream', () => {
        const written = [];
        const original = process.stdout.write.bind(process.stdout);
        process.stdout.write = ((chunk) => {
            written.push(chunk.toString());
            return true;
        });
        try {
            (0, logger_1.createLogger)().info({ route: 'GET /x' }, 'to stdout');
        }
        finally {
            process.stdout.write = original;
        }
        (0, vitest_1.expect)(written.join('')).toContain('"route":"GET /x"');
    });
    vitest_1.it.each([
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
        const logger = (0, logger_1.createLogger)({ stream: out.stream });
        logger.error({ route: 'POST /x', ...fields }, 'failure');
        (0, vitest_1.expect)(out.raw()).not.toContain(leaked);
        (0, vitest_1.expect)(out.raw()).toContain(logger_1.REDACTED);
    });
    (0, vitest_1.it)('giữ nguyên các trường không nhạy cảm khi che trường nhạy cảm', () => {
        const out = capture();
        const logger = (0, logger_1.createLogger)({ stream: out.stream });
        logger.info({ route: 'POST /login', result: 'ok', durationMs: 7, referenceId: 'REF-1', password: 'x' }, 'login');
        (0, vitest_1.expect)(out.lines()[0]).toMatchObject({ route: 'POST /login', result: 'ok', durationMs: 7, referenceId: 'REF-1' });
    });
    (0, vitest_1.describe)('Error object (RZ-92/RZ-93): chỉ giữ type, code, status, referenceId', () => {
        function leakyError() {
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
        (0, vitest_1.it)('logger.error({ err }) không ghi message, stack, config, response, cause', () => {
            const out = capture();
            (0, logger_1.createLogger)({ stream: out.stream }).error({ err: leakyError(), route: 'POST /x' }, 'failed');
            for (const leaked of LEAKS)
                (0, vitest_1.expect)(out.raw()).not.toContain(leaked);
            (0, vitest_1.expect)(out.lines()[0]).toMatchObject({
                route: 'POST /x',
                msg: 'failed',
                err: { type: 'Error', code: 'ECONNRESET', status: 502, referenceId: 'REF-9' },
            });
            (0, vitest_1.expect)(Object.keys(out.lines()[0].err).sort()).toEqual(['code', 'referenceId', 'status', 'type']);
        });
        (0, vitest_1.it)('logger.error(err) không dùng err.message làm msg', () => {
            const out = capture();
            (0, logger_1.createLogger)({ stream: out.stream }).error(leakyError());
            for (const leaked of LEAKS)
                (0, vitest_1.expect)(out.raw()).not.toContain(leaked);
            (0, vitest_1.expect)(out.lines()[0]).toMatchObject({ err: { type: 'Error', code: 'ECONNRESET' } });
        });
        (0, vitest_1.it)('Error lồng dưới khoá khác (error, cause trong object) cũng được rút gọn', () => {
            const out = capture();
            (0, logger_1.createLogger)({ stream: out.stream }).error({ failure: { error: leakyError() }, list: [leakyError()] }, 'failed');
            for (const leaked of LEAKS)
                (0, vitest_1.expect)(out.raw()).not.toContain(leaked);
        });
        (0, vitest_1.it)('Error lớp con giữ tên lớp; code không an toàn bị bỏ', () => {
            class MailError extends Error {
            }
            const out = capture();
            (0, logger_1.createLogger)({ stream: out.stream }).error({ err: Object.assign(new MailError('x'), { code: 'has spaces=secret-code' }) }, 'failed');
            (0, vitest_1.expect)(out.lines()[0].err).toEqual({ type: 'MailError' });
            (0, vitest_1.expect)(out.raw()).not.toContain('secret-code');
        });
    });
    vitest_1.it.each([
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
        (0, logger_1.createLogger)({ stream: out.stream }).error({ route: 'GET /x', req: { headers: { [key]: value, accept: 'json' } } }, 'failure');
        const [entry] = out.lines();
        (0, vitest_1.expect)(entry.req.headers).toEqual({ [key]: logger_1.REDACTED, accept: 'json' });
        for (const secret of [value].flat())
            (0, vitest_1.expect)(out.raw()).not.toContain(secret);
    });
    function nest(depth, leaf) {
        let node = leaf;
        for (let level = depth - 1; level >= 0; level--)
            node = { [`l${level}`]: node };
        return node;
    }
    vitest_1.it.each([5, 6, 10])('che mật khẩu ở độ sâu %i', (depth) => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).error(nest(depth, { password: `deep-pass-${depth}`, keep: 'ok' }), 'failure');
        (0, vitest_1.expect)(out.raw()).not.toContain(`deep-pass-${depth}`);
        let node = out.lines()[0];
        for (let level = 0; level < depth; level++)
            node = node[`l${level}`];
        (0, vitest_1.expect)(node).toEqual({ password: logger_1.REDACTED, keep: 'ok' });
    });
    (0, vitest_1.it)('che trường trong mảng object, kể cả mảng lồng mảng', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).error({
            items: [{ password: 'arr-pass-1', n: 1 }, { ok: true, token: 'arr-tok-2' }],
            grid: [[{ secret: 'arr-sec-3' }]],
            wrap: nest(6, { list: [{ password: 'arr-pass-4' }] }),
        }, 'failure');
        (0, vitest_1.expect)(out.raw()).not.toMatch(/arr-pass-1|arr-tok-2|arr-sec-3|arr-pass-4/);
        (0, vitest_1.expect)(out.lines()[0]).toMatchObject({
            items: [{ password: logger_1.REDACTED, n: 1 }, { ok: true, token: logger_1.REDACTED }],
            grid: [[{ secret: logger_1.REDACTED }]],
        });
    });
    (0, vitest_1.it)('che Bearer token trong chuỗi msg', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info('gọi API với Authorization: Bearer abc.def-ghi_jkl');
        (0, vitest_1.expect)(out.raw()).not.toContain('abc.def-ghi_jkl');
        (0, vitest_1.expect)(out.lines()[0].msg).toBe('gọi API với Authorization: Bearer [REDACTED]');
    });
    (0, vitest_1.it)('che token=... trong chuỗi msg', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info('refresh lỗi token=msg-tok-1 password=msg-pw-2 thử lại');
        (0, vitest_1.expect)(out.raw()).not.toMatch(/msg-tok-1|msg-pw-2/);
        (0, vitest_1.expect)(out.lines()[0].msg).toBe('refresh lỗi token=[REDACTED] password=[REDACTED] thử lại');
    });
    (0, vitest_1.it)('che tham số định dạng của msg', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info('gọi %s', '/cb?access_token=fmt-tok');
        (0, vitest_1.expect)(out.raw()).not.toContain('fmt-tok');
    });
    (0, vitest_1.it)('che code và token trong URL, giữ phần còn lại', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info({ url: '/cb?code=OAUTHCODE&token=URLTOK&state=ok' }, 'callback');
        (0, vitest_1.expect)(out.raw()).not.toMatch(/OAUTHCODE|URLTOK/);
        (0, vitest_1.expect)(out.lines()[0].url).toBe('/cb?code=[REDACTED]&token=[REDACTED]&state=ok');
    });
    (0, vitest_1.it)('che mật khẩu trong userinfo của URL', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info({ target: 'postgres://app:db-pw-1@db:5432/mail' }, 'connect');
        (0, vitest_1.expect)(out.raw()).not.toContain('db-pw-1');
        (0, vitest_1.expect)(out.lines()[0].target).toBe('postgres://[REDACTED]@db:5432/mail');
    });
    (0, vitest_1.it)('che Buffer (nội dung nhị phân của thư) dưới khoá bất kỳ', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info({ payload: Buffer.from('mime-secret-bytes') }, 'got');
        (0, vitest_1.expect)(out.raw()).not.toMatch(/mime-secret-bytes|"data":\[/);
    });
    (0, vitest_1.it)('che bindings của child logger', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream })
            .child({ password: 'child-pw', scope: 'auth', deep: nest(6, { token: 'child-deep-tok' }) })
            .child({ secret: 'grandchild-sec', step: 2 })
            .info('x');
        (0, vitest_1.expect)(out.raw()).not.toMatch(/child-pw|child-deep-tok|grandchild-sec/);
        (0, vitest_1.expect)(out.lines()[0]).toMatchObject({ scope: 'auth', step: 2, password: logger_1.REDACTED, secret: logger_1.REDACTED });
    });
    (0, vitest_1.it)('object vòng tham chiếu không treo và vẫn che bí mật sâu bên trong', () => {
        const root = { name: 'root' };
        const deep = { password: 'cyc-pw', back: root };
        root.l1 = { l2: { l3: { l4: { l5: deep } } } };
        root.self = root;
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).error(root, 'cycle');
        (0, vitest_1.expect)(out.raw()).not.toContain('cyc-pw');
        (0, vitest_1.expect)(out.lines()[0]).toMatchObject({ name: 'root', self: '[Circular]' });
    });
    (0, vitest_1.it)('cấu trúc lồng quá sâu không làm tràn stack và không lộ bí mật', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).error(nest(5000, { password: 'abyss-pw' }), 'abyss');
        (0, vitest_1.expect)(out.raw()).not.toContain('abyss-pw');
    });
    (0, vitest_1.it)('giữ nguyên trường không nhạy cảm, kể cả lồng sâu, mảng, số, boolean, null', () => {
        const out = capture();
        (0, logger_1.createLogger)({ stream: out.stream }).info({
            route: 'GET /mail/inbox',
            result: 'ok',
            durationMs: 12,
            referenceId: 'REF-77',
            meta: { page: 2, flags: [true, false, null], nested: { a: { b: { c: { d: { e: 'visible' } } } } } },
            when: new Date('2026-01-02T03:04:05.000Z'),
        }, 'done');
        const [entry] = out.lines();
        (0, vitest_1.expect)(entry).toMatchObject({
            level: 30,
            msg: 'done',
            route: 'GET /mail/inbox',
            result: 'ok',
            durationMs: 12,
            referenceId: 'REF-77',
            meta: { page: 2, flags: [true, false, null], nested: { a: { b: { c: { d: { e: 'visible' } } } } } },
            when: '2026-01-02T03:04:05.000Z',
        });
        (0, vitest_1.expect)(typeof entry.time).toBe('number');
        (0, vitest_1.expect)(out.raw()).not.toContain(logger_1.REDACTED);
    });
});
