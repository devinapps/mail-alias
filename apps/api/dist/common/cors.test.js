"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const node_fs_1 = require("node:fs");
const node_http_1 = require("node:http");
const node_path_1 = require("node:path");
const node_stream_1 = require("node:stream");
const vitest_1 = require("vitest");
const cors_1 = require("./cors");
const http_exception_filter_1 = require("./errors/http-exception.filter");
const logger_1 = require("./logging/logger");
const WEB_ORIGIN = 'https://staging.app.invalid';
const EVIL = 'https://evil.example';
let ProbeController = class ProbeController {
    ping() {
        return { ok: true };
    }
    echo(body) {
        return { received: JSON.stringify(body).length };
    }
};
__decorate([
    (0, common_1.Get)('ping'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "ping", null);
__decorate([
    (0, common_1.Post)('echo'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "echo", null);
ProbeController = __decorate([
    (0, common_1.Controller)()
], ProbeController);
let ProbeModule = class ProbeModule {
};
ProbeModule = __decorate([
    (0, common_1.Module)({ controllers: [ProbeController] })
], ProbeModule);
const apps = [];
const BODY_LIMIT_BYTES = 1024;
// withHttp: lắp đặt giống main.ts (configureCors rồi configureHttp với giới hạn body nhỏ) để thử các đường lỗi.
async function start(webOrigin, { withHttp = false } = {}) {
    const app = await core_1.NestFactory.create(ProbeModule, { logger: false, bodyParser: !withHttp });
    (0, cors_1.configureCors)(app, { webOrigin: webOrigin });
    if (withHttp) {
        const stream = new node_stream_1.Writable({ write: (_chunk, _encoding, done) => done() });
        (0, http_exception_filter_1.configureHttp)(app, { bodyLimitBytes: BODY_LIMIT_BYTES, logger: (0, logger_1.createLogger)({ stream }) });
    }
    await app.listen(0, '127.0.0.1');
    apps.push(app);
    return `http://127.0.0.1:${app.getHttpServer().address().port}`;
}
(0, vitest_1.afterEach)(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
});
// fetch của Node không cho đặt Origin tùy ý; dùng node:http để gửi đúng giá trị thô.
function send(base, method, origin, { path = '/ping', body } = {}) {
    const headers = {};
    if (origin !== undefined)
        headers.origin = origin;
    if (body !== undefined)
        headers['content-type'] = 'application/json';
    if (method === 'OPTIONS') {
        headers['access-control-request-method'] = 'POST';
        headers['access-control-request-headers'] = 'content-type';
    }
    return new Promise((resolve, reject) => {
        const req = (0, node_http_1.request)(new URL(path, base), { method, headers }, (res) => {
            res.resume();
            res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers }));
        });
        req.on('error', reject);
        req.end(body);
    });
}
function expectNoCorsGrant(headers) {
    (0, vitest_1.expect)(headers['access-control-allow-origin']).toBeUndefined();
    (0, vitest_1.expect)(headers['access-control-allow-credentials']).toBeUndefined();
    (0, vitest_1.expect)(headers['access-control-allow-methods']).toBeUndefined();
    (0, vitest_1.expect)(headers['access-control-allow-headers']).toBeUndefined();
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
    'HTTPS://staging.app.invalid', // scheme viết hoa
    'https://staging.app.invalid:443', // cổng mặc định viết tường minh
    'https://user@staging.app.invalid', // userinfo
    'https://user:pass@staging.app.invalid',
    'https://staging.app.invalid.', // dấu chấm cuối host
    'null',
    '*',
    '',
];
(0, vitest_1.describe)('CORS chỉ nhận origin web của môi trường (SPEC-4/R-13)', () => {
    (0, vitest_1.it)('SPEC-4/AC-40 preflight từ https://evil.example không có allow-origin', async () => {
        const base = await start(WEB_ORIGIN);
        const { headers } = await send(base, 'OPTIONS', EVIL);
        expectNoCorsGrant(headers);
    });
    (0, vitest_1.it)('SPEC-4/AC-40 request thật từ https://evil.example không có allow-origin', async () => {
        const base = await start(WEB_ORIGIN);
        const { headers } = await send(base, 'GET', EVIL);
        expectNoCorsGrant(headers);
    });
    (0, vitest_1.it)('SPEC-4/AC-40 đối chứng dương: origin của môi trường được allow-origin đúng nguyên văn, cả preflight và request thật', async () => {
        const base = await start(WEB_ORIGIN);
        const preflight = await send(base, 'OPTIONS', WEB_ORIGIN);
        (0, vitest_1.expect)(preflight.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
        (0, vitest_1.expect)(preflight.headers['access-control-allow-credentials']).toBe('true');
        (0, vitest_1.expect)(String(preflight.headers['access-control-allow-methods']).split(',')).toContain('POST');
        (0, vitest_1.expect)(String(preflight.headers['access-control-allow-headers']).toLowerCase()).toBe('content-type');
        const real = await send(base, 'GET', WEB_ORIGIN);
        (0, vitest_1.expect)(real.status).toBe(200);
        (0, vitest_1.expect)(real.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
    });
    vitest_1.it.each(NEAR_MISSES)('SPEC-4/AC-40 origin gần giống %j bị từ chối ở preflight và request thật', async (origin) => {
        const base = await start(WEB_ORIGIN);
        expectNoCorsGrant((await send(base, 'OPTIONS', origin)).headers);
        expectNoCorsGrant((await send(base, 'GET', origin)).headers);
    });
    (0, vitest_1.it)('SPEC-4/AC-40 request không có Origin không nhận header CORS nào', async () => {
        const base = await start(WEB_ORIGIN);
        expectNoCorsGrant((await send(base, 'GET', undefined)).headers);
    });
    (0, vitest_1.it)('SPEC-4/AC-40 phản hồi phụ thuộc Origin nên có Vary: Origin cả khi từ chối', async () => {
        const base = await start(WEB_ORIGIN);
        for (const origin of [WEB_ORIGIN, EVIL]) {
            const { headers } = await send(base, 'GET', origin);
            (0, vitest_1.expect)(String(headers.vary).toLowerCase()).toContain('origin');
        }
    });
    // Cấu hình không dùng được thì từ chối tất cả: không "*", không phản chiếu Origin của request.
    vitest_1.it.each([undefined, null, '', ' ', '*', 'null', 'https://staging.app.invalid/', 'staging.app.invalid', 42, ['https://staging.app.invalid']])('SPEC-4/AC-40 fail-closed: cấu hình origin %j thì không origin nào nhận allow-origin', async (config) => {
        const base = await start(config);
        // Cả chính giá trị cấu hình lỗi gửi làm Origin cũng không được nhận.
        for (const origin of [EVIL, 'null', '*', WEB_ORIGIN, `${WEB_ORIGIN}/`, typeof config === 'string' ? config : undefined, undefined]) {
            expectNoCorsGrant((await send(base, 'OPTIONS', origin)).headers);
            expectNoCorsGrant((await send(base, 'GET', origin)).headers);
        }
    });
});
// Đường lỗi do configureHttp sinh ra (413, 400, 404) cũng phải mang header CORS của origin hợp lệ,
// nếu không trình duyệt của web app không đọc được thân lỗi chuẩn { code, message, referenceId }.
(0, vitest_1.describe)('CORS trên đường lỗi (SPEC-4/R-13, DSN-1/RZ-93)', () => {
    const OVERSIZED = JSON.stringify({ filler: 'x'.repeat(BODY_LIMIT_BYTES * 2) });
    const BROKEN_JSON = '{"a":';
    const ERROR_CASES = [
        { name: 'POST thân quá lớn trả 413', method: 'POST', path: '/echo', body: OVERSIZED, status: 413 },
        { name: 'POST JSON hỏng trả 400', method: 'POST', path: '/echo', body: BROKEN_JSON, status: 400 },
        { name: 'route không tồn tại trả 404', method: 'GET', path: '/khong-co', body: undefined, status: 404 },
    ];
    vitest_1.it.each(ERROR_CASES)('SPEC-4/AC-40 $name với Origin đúng có allow-origin đúng và Vary: Origin', async ({ method, path, body, status }) => {
        const base = await start(WEB_ORIGIN, { withHttp: true });
        const { status: actual, headers } = await send(base, method, WEB_ORIGIN, { path, body });
        (0, vitest_1.expect)(actual).toBe(status);
        (0, vitest_1.expect)(headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
        (0, vitest_1.expect)(headers['access-control-allow-credentials']).toBe('true');
        (0, vitest_1.expect)(String(headers.vary).toLowerCase()).toContain('origin');
    });
    vitest_1.it.each(ERROR_CASES)('SPEC-4/AC-40 $name với Origin sai không có allow-origin', async ({ method, path, body, status }) => {
        const base = await start(WEB_ORIGIN, { withHttp: true });
        const { status: actual, headers } = await send(base, method, EVIL, { path, body });
        (0, vitest_1.expect)(actual).toBe(status);
        expectNoCorsGrant(headers);
    });
    // CORS phải đứng trước configureHttp trong main.ts: middleware đăng ký sau không chạy cho lỗi sinh ra ở body parser.
    (0, vitest_1.it)('SPEC-4/AC-40 main.ts gọi configureCors trước configureHttp', () => {
        const main = (0, node_fs_1.readFileSync)((0, node_path_1.join)(__dirname, '../main.ts'), 'utf8');
        const cors = main.indexOf('configureCors(app');
        const http = main.indexOf('configureHttp(app');
        (0, vitest_1.expect)(cors).toBeGreaterThan(-1);
        (0, vitest_1.expect)(http).toBeGreaterThan(cors);
    });
});
