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
const class_validator_1 = require("class-validator");
const node_stream_1 = require("node:stream");
const vitest_1 = require("vitest");
const logger_1 = require("../logging/logger");
const error_codes_1 = require("./error-codes");
const http_exception_filter_1 = require("./http-exception.filter");
const reference_id_1 = require("./reference-id");
class CreateThingDto {
    name;
    quantity;
}
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], CreateThingDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    __metadata("design:type", Number)
], CreateThingDto.prototype, "quantity", void 0);
const GOOGLE_BODY = { error: { code: 403, message: 'insufficientPermissions', errors: [{ reason: 'insufficientPermissions' }] } };
let ProbeController = class ProbeController {
    echo(body) {
        return { received: JSON.stringify(body).length };
    }
    create(dto) {
        return dto;
    }
    boom() {
        throw new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2 at /srv/app/dist/db.js:42');
    }
    google() {
        throw new common_1.HttpException(GOOGLE_BODY, 403);
    }
    // Lỗi kiểu axios/Gaxios của Google: object thường có `status`, không phải lỗi của body-parser.
    axios() {
        throw { status: 401, message: 'invalid_grant refresh_token=abc', response: { status: 401 } };
    }
    error404() {
        throw Object.assign(new Error('not found upstream'), { status: 404 });
    }
    teapot() {
        throw new common_1.HttpException('tea', 418);
    }
    customResponse() {
        throw new common_1.HttpException({ secret: 'LEAK-ME', details: { internal: 'LEAK-ME-TOO' }, code: 'LEAK_CODE' }, 400);
    }
    appError() {
        throw new error_codes_1.AppError('CURRENT_PASSWORD_INCORRECT', 400, { rules: ['min_length'] });
    }
    appErrorPlain() {
        throw new error_codes_1.AppError('SOMETHING_STABLE', 409);
    }
    appErrorSecret() {
        throw new error_codes_1.AppError('WITH_DETAILS', 400, { hint: 'DETAIL-MARKER-12345' });
    }
};
__decorate([
    (0, common_1.Post)('echo'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "echo", null);
__decorate([
    (0, common_1.Post)('things'),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [CreateThingDto]),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "create", null);
__decorate([
    (0, common_1.Get)('boom'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "boom", null);
__decorate([
    (0, common_1.Get)('google'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "google", null);
__decorate([
    (0, common_1.Get)('axios'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "axios", null);
__decorate([
    (0, common_1.Get)('error-404'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "error404", null);
__decorate([
    (0, common_1.Get)('teapot'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "teapot", null);
__decorate([
    (0, common_1.Get)('custom-response'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "customResponse", null);
__decorate([
    (0, common_1.Get)('app-error'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "appError", null);
__decorate([
    (0, common_1.Get)('app-error-plain'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "appErrorPlain", null);
__decorate([
    (0, common_1.Get)('app-error-secret'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "appErrorSecret", null);
ProbeController = __decorate([
    (0, common_1.Controller)()
], ProbeController);
let ProbeModule = class ProbeModule {
};
ProbeModule = __decorate([
    (0, common_1.Module)({ controllers: [ProbeController] })
], ProbeModule);
function logCapture() {
    const chunks = [];
    const stream = new node_stream_1.Writable({
        write(chunk, _encoding, done) {
            chunks.push(String(chunk));
            done();
        },
    });
    return {
        stream,
        raw: () => chunks.join(''),
        lines: () => chunks
            .join('')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line)),
    };
}
const open = [];
async function startApp(bodyLimitBytes = 1_048_576) {
    const log = logCapture();
    const app = await core_1.NestFactory.create(ProbeModule, { bodyParser: false, logger: false });
    (0, http_exception_filter_1.configureHttp)(app, { bodyLimitBytes, logger: (0, logger_1.createLogger)({ stream: log.stream }) });
    await app.listen(0, '127.0.0.1');
    open.push(app);
    return { base: await app.getUrl(), log };
}
(0, vitest_1.afterEach)(async () => {
    await Promise.all(open.splice(0).map((app) => app.close()));
});
function post(base, path, body) {
    return fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
}
// Thân JSON hợp lệ có đúng `size` byte.
function jsonOfSize(size) {
    const overhead = '{"a":""}'.length;
    return `{"a":"${'x'.repeat(size - overhead)}"}`;
}
const STACK_OR_INTERNALS = /SyntaxError|Unexpected|node_modules|\.js:\d+|\bat\s+\S+\s+\(|stack/i;
(0, vitest_1.describe)('reference ID và mã lỗi chung', () => {
    (0, vitest_1.it)('DSN-1/RZ-93: generateReferenceId trả chuỗi 16 ký tự hex in hoa, mỗi lần một giá trị khác', () => {
        const ids = new Set(Array.from({ length: 200 }, () => (0, reference_id_1.generateReferenceId)()));
        (0, vitest_1.expect)(ids.size).toBe(200);
        for (const id of ids)
            (0, vitest_1.expect)(id).toMatch(reference_id_1.REFERENCE_ID_PATTERN);
        (0, vitest_1.expect)(reference_id_1.REFERENCE_ID_PATTERN.source).toBe('^[0-9A-F]{16}$');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: mã lỗi chung theo trạng thái HTTP, trạng thái lạ rơi về INTERNAL_ERROR', () => {
        (0, vitest_1.expect)([400, 401, 403, 404, 409, 413, 422, 429, 500, 503].map(error_codes_1.errorCodeForStatus)).toEqual([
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
        (0, vitest_1.expect)((0, error_codes_1.errorCodeForStatus)(418)).toBe(error_codes_1.ErrorCode.BAD_REQUEST);
        (0, vitest_1.expect)(error_codes_1.STANDARD_MESSAGE).toBe('Đã xảy ra lỗi.');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: mọi trạng thái 400-499 ngoài bảng rơi về BAD_REQUEST, 500 trở lên và giá trị ngoài miền rơi về INTERNAL_ERROR', () => {
        (0, vitest_1.expect)([405, 408, 410, 415, 418, 451, 499].map(error_codes_1.errorCodeForStatus)).toEqual(Array(7).fill('BAD_REQUEST'));
        (0, vitest_1.expect)([500, 501, 502, 504, 599].map(error_codes_1.errorCodeForStatus)).toEqual(Array(5).fill('INTERNAL_ERROR'));
        (0, vitest_1.expect)([200, 302, 399, 600, NaN].map(error_codes_1.errorCodeForStatus)).toEqual(Array(5).fill('INTERNAL_ERROR'));
    });
});
(0, vitest_1.describe)('exception filter toàn cục', () => {
    (0, vitest_1.it)('SPEC-4/AC-47: body JSON sai định dạng trả 400 với thông báo chuẩn có reference ID, không stack trace', async () => {
        const { base, log } = await startApp();
        const response = await post(base, '/echo', '{"a":');
        const text = await response.text();
        const body = JSON.parse(text);
        (0, vitest_1.expect)(response.status).toBe(400);
        (0, vitest_1.expect)(body).toEqual({
            code: 'BAD_REQUEST',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
        });
        (0, vitest_1.expect)(text).not.toMatch(STACK_OR_INTERNALS);
        const lines = log.lines();
        (0, vitest_1.expect)(lines).toHaveLength(1);
        (0, vitest_1.expect)(lines[0]).toMatchObject({ route: 'POST /echo', result: 'error', referenceId: body.referenceId, status: 400, code: 'BAD_REQUEST' });
        (0, vitest_1.expect)(typeof lines[0].durationMs).toBe('number');
        (0, vitest_1.expect)(lines[0].durationMs).toBeGreaterThanOrEqual(0);
        (0, vitest_1.expect)(log.raw()).not.toMatch(STACK_OR_INTERNALS);
    });
    (0, vitest_1.it)('SPEC-4/AC-47: ValidationPipe toàn cục, DTO sai định dạng trả 400 cùng thông báo chuẩn, không lộ thông báo của class-validator', async () => {
        const { base, log } = await startApp();
        const response = await post(base, '/things', '{"name":7,"quantity":0}');
        const text = await response.text();
        const body = JSON.parse(text);
        (0, vitest_1.expect)(response.status).toBe(400);
        (0, vitest_1.expect)(body).toEqual({
            code: 'BAD_REQUEST',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
        });
        (0, vitest_1.expect)(text).not.toMatch(/must be|should not|quantity|name/);
        (0, vitest_1.expect)(log.lines()).toEqual([
            vitest_1.expect.objectContaining({ route: 'POST /things', result: 'error', referenceId: body.referenceId, status: 400 }),
        ]);
    });
    (0, vitest_1.it)('SPEC-4/AC-47: ValidationPipe nhận DTO hợp lệ', async () => {
        const { base, log } = await startApp();
        const response = await post(base, '/things', '{"name":"a","quantity":2}');
        (0, vitest_1.expect)(response.status).toBe(201);
        (0, vitest_1.expect)(await response.json()).toEqual({ name: 'a', quantity: 2 });
        (0, vitest_1.expect)(log.raw()).toBe('');
    });
    (0, vitest_1.it)('SPEC-4/AC-47: ValidationPipe cấm trường thừa (mass-assignment): thêm role trả 400 chuẩn, không âm thầm bỏ trường', async () => {
        const { base, log } = await startApp();
        const response = await post(base, '/things', '{"name":"a","quantity":2,"role":"admin"}');
        const text = await response.text();
        const body = JSON.parse(text);
        (0, vitest_1.expect)(response.status).toBe(400);
        (0, vitest_1.expect)(body).toEqual({
            code: 'BAD_REQUEST',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
        });
        (0, vitest_1.expect)(text).not.toMatch(/role|should not exist|property/);
        (0, vitest_1.expect)(log.lines()).toEqual([vitest_1.expect.objectContaining({ route: 'POST /things', status: 400, code: 'BAD_REQUEST' })]);
    });
    (0, vitest_1.it)('SPEC-4/AC-48: giới hạn body trong cấu hình là 1 MB, body 1 048 577 byte trả 413 với thông báo chuẩn có reference ID', async () => {
        const { base, log } = await startApp(1_048_576);
        const response = await post(base, '/echo', jsonOfSize(1_048_577));
        const text = await response.text();
        const body = JSON.parse(text);
        (0, vitest_1.expect)(response.status).toBe(413);
        (0, vitest_1.expect)(body).toEqual({
            code: 'PAYLOAD_TOO_LARGE',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
        });
        (0, vitest_1.expect)(text).not.toMatch(/entity|limit|1048/i);
        (0, vitest_1.expect)(log.lines()).toEqual([
            vitest_1.expect.objectContaining({ route: 'POST /echo', result: 'error', referenceId: body.referenceId, status: 413, code: 'PAYLOAD_TOO_LARGE' }),
        ]);
    });
    (0, vitest_1.it)('SPEC-4/AC-48: body đúng 1 048 576 byte (bằng giới hạn) vẫn được nhận', async () => {
        const { base } = await startApp(1_048_576);
        const response = await post(base, '/echo', jsonOfSize(1_048_576));
        (0, vitest_1.expect)(response.status).toBe(201);
        (0, vitest_1.expect)(await response.json()).toEqual({ received: 1_048_576 });
    });
    (0, vitest_1.it)('SPEC-4/AC-48: giới hạn lấy từ cấu hình chứ không phải hằng số: giới hạn 100 byte, body 100 byte nhận, 101 byte trả 413', async () => {
        const { base } = await startApp(100);
        (0, vitest_1.expect)((await post(base, '/echo', jsonOfSize(100))).status).toBe(201);
        (0, vitest_1.expect)((await post(base, '/echo', jsonOfSize(101))).status).toBe(413);
    });
    (0, vitest_1.it)('DSN-1/RZ-93: lỗi bất ngờ trả 500 INTERNAL_ERROR, không message, đường dẫn hay bí mật trong body và log; reference ID có đúng một dòng log', async () => {
        const { base, log } = await startApp();
        const response = await fetch(`${base}/boom`);
        const text = await response.text();
        const body = JSON.parse(text);
        (0, vitest_1.expect)(response.status).toBe(500);
        (0, vitest_1.expect)(body).toEqual({
            code: 'INTERNAL_ERROR',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
        });
        for (const secret of ['ECONNREFUSED', '10.0.0.5', 'hunter2', '/srv/app', 'db.js']) {
            (0, vitest_1.expect)(text).not.toContain(secret);
            (0, vitest_1.expect)(log.raw()).not.toContain(secret);
        }
        const lines = log.lines();
        (0, vitest_1.expect)(lines).toHaveLength(1);
        (0, vitest_1.expect)(lines[0]).toMatchObject({ route: 'GET /boom', result: 'error', referenceId: body.referenceId, status: 500, code: 'INTERNAL_ERROR' });
        (0, vitest_1.expect)(lines[0].err).toEqual({ type: 'Error' });
    });
    (0, vitest_1.it)('DSN-1/RZ-93: lỗi thô của Google không vào body lẫn log, chỉ còn trạng thái, mã chung và reference ID', async () => {
        const { base, log } = await startApp();
        const response = await fetch(`${base}/google`);
        const text = await response.text();
        const body = JSON.parse(text);
        (0, vitest_1.expect)(response.status).toBe(403);
        (0, vitest_1.expect)(body).toEqual({
            code: 'FORBIDDEN',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
        });
        (0, vitest_1.expect)(text).not.toContain('insufficientPermissions');
        (0, vitest_1.expect)(log.raw()).not.toContain('insufficientPermissions');
        (0, vitest_1.expect)(log.lines()).toEqual([
            vitest_1.expect.objectContaining({ route: 'GET /google', status: 403, code: 'FORBIDDEN', referenceId: body.referenceId }),
        ]);
    });
    (0, vitest_1.it)('DSN-1/RZ-93: route không tồn tại trả 404 NOT_FOUND với thông báo chuẩn, không lộ "Cannot GET"', async () => {
        const { base } = await startApp();
        const response = await fetch(`${base}/khong-co?token=abc123`);
        const text = await response.text();
        const body = JSON.parse(text);
        (0, vitest_1.expect)(response.status).toBe(404);
        (0, vitest_1.expect)(body.code).toBe('NOT_FOUND');
        (0, vitest_1.expect)(text).not.toContain('Cannot GET');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: query string không vào route của dòng log', async () => {
        const { base, log } = await startApp();
        await fetch(`${base}/khong-co?token=abc123`);
        (0, vitest_1.expect)(log.lines()[0].route).toBe('GET /khong-co');
        (0, vitest_1.expect)(log.raw()).not.toContain('abc123');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: reference ID của hai lỗi liên tiếp khác nhau và mỗi cái khớp đúng một dòng log', async () => {
        const { base, log } = await startApp();
        const first = await (await fetch(`${base}/boom`)).json();
        const second = await (await fetch(`${base}/boom`)).json();
        (0, vitest_1.expect)(first.referenceId).not.toBe(second.referenceId);
        (0, vitest_1.expect)(log.lines().map((line) => line.referenceId)).toEqual([first.referenceId, second.referenceId]);
    });
});
(0, vitest_1.describe)('exception filter: tin cậy trạng thái, mã lỗi và lỗi do ứng dụng viết', () => {
    async function standardBody(base, path) {
        const response = await fetch(`${base}${path}`);
        const text = await response.text();
        return { status: response.status, text, body: JSON.parse(text) };
    }
    (0, vitest_1.it)('DSN-1/RZ-93: object thường có status 401 (kiểu lỗi axios của Google) thành 500 INTERNAL_ERROR, không mượn trạng thái', async () => {
        const { base, log } = await startApp();
        const { status, body, text } = await standardBody(base, '/axios');
        (0, vitest_1.expect)(status).toBe(500);
        (0, vitest_1.expect)(body.code).toBe('INTERNAL_ERROR');
        (0, vitest_1.expect)(text).not.toMatch(/invalid_grant|refresh_token/);
        (0, vitest_1.expect)(log.lines()).toEqual([vitest_1.expect.objectContaining({ status: 500, code: 'INTERNAL_ERROR' })]);
    });
    (0, vitest_1.it)('DSN-1/RZ-93: Error thường có .status = 404 thành 500 INTERNAL_ERROR', async () => {
        const { base } = await startApp();
        const { status, body } = await standardBody(base, '/error-404');
        (0, vitest_1.expect)(status).toBe(500);
        (0, vitest_1.expect)(body.code).toBe('INTERNAL_ERROR');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: lỗi của body-parser vẫn giữ trạng thái: JSON hỏng 400, quá giới hạn 413, charset lạ 415, encoding lạ 415', async () => {
        const { base } = await startApp(100);
        (0, vitest_1.expect)((await post(base, '/echo', '{"a":')).status).toBe(400);
        (0, vitest_1.expect)((await post(base, '/echo', jsonOfSize(101))).status).toBe(413);
        const charset = await fetch(`${base}/echo`, {
            method: 'POST',
            headers: { 'content-type': 'application/json; charset=iso-8859-1' },
            body: '{"a":1}',
        });
        (0, vitest_1.expect)(charset.status).toBe(415);
        (0, vitest_1.expect)((await charset.json()).code).toBe('BAD_REQUEST');
        const encoding = await fetch(`${base}/echo`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'content-encoding': 'x-unknown' },
            body: '{"a":1}',
        });
        (0, vitest_1.expect)(encoding.status).toBe(415);
        (0, vitest_1.expect)((await encoding.json()).code).toBe('BAD_REQUEST');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: HttpException 418 giữ trạng thái và mang mã BAD_REQUEST, không INTERNAL_ERROR', async () => {
        const { base } = await startApp();
        const { status, body } = await standardBody(base, '/teapot');
        (0, vitest_1.expect)(status).toBe(418);
        (0, vitest_1.expect)(body.code).toBe('BAD_REQUEST');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: AppError đưa code và details do ứng dụng viết vào thân, cùng message và referenceId, không trường nào khác', async () => {
        const { base, log } = await startApp();
        const { status, body } = await standardBody(base, '/app-error');
        (0, vitest_1.expect)(status).toBe(400);
        (0, vitest_1.expect)(body).toEqual({
            code: 'CURRENT_PASSWORD_INCORRECT',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
            details: { rules: ['min_length'] },
        });
        (0, vitest_1.expect)(log.lines()).toEqual([
            vitest_1.expect.objectContaining({ status: 400, code: 'CURRENT_PASSWORD_INCORRECT', referenceId: body.referenceId }),
        ]);
    });
    (0, vitest_1.it)('DSN-1/RZ-93: AppError không có details thì thân không có khoá details', async () => {
        const { base } = await startApp();
        const { status, body } = await standardBody(base, '/app-error-plain');
        (0, vitest_1.expect)(status).toBe(409);
        (0, vitest_1.expect)(Object.keys(body).sort()).toEqual(['code', 'message', 'referenceId']);
        (0, vitest_1.expect)(body.code).toBe('SOMETHING_STABLE');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: dòng log không bao giờ chứa details của AppError', async () => {
        const { base, log } = await startApp();
        const { body } = await standardBody(base, '/app-error-secret');
        (0, vitest_1.expect)(body.details).toEqual({ hint: 'DETAIL-MARKER-12345' });
        (0, vitest_1.expect)(log.raw()).not.toContain('DETAIL-MARKER-12345');
        (0, vitest_1.expect)(log.raw()).not.toContain('details');
    });
    (0, vitest_1.it)('DSN-1/RZ-93: HttpException thường với response tuỳ ý không rò details, code hay trường nào vào thân', async () => {
        const { base, log } = await startApp();
        const { status, body, text } = await standardBody(base, '/custom-response');
        (0, vitest_1.expect)(status).toBe(400);
        (0, vitest_1.expect)(body).toEqual({
            code: 'BAD_REQUEST',
            message: `Đã xảy ra lỗi. Mã tham chiếu: ${body.referenceId}`,
            referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
        });
        (0, vitest_1.expect)(text).not.toMatch(/LEAK/);
        (0, vitest_1.expect)(log.raw()).not.toMatch(/LEAK/);
    });
    (0, vitest_1.it)('DSN-1/RZ-93: route trong log bị cắt còn 200 ký tự đường dẫn', async () => {
        const { base, log } = await startApp();
        await fetch(`${base}/${'a'.repeat(3000)}?token=abc123`);
        const route = String(log.lines()[0].route);
        (0, vitest_1.expect)(route).toBe(`GET /${'a'.repeat(199)}`);
        (0, vitest_1.expect)(route.length).toBe('GET '.length + 200);
    });
    // Gọi thẳng bộ lọc với host giả: không phụ thuộc cách Nest bọc lỗi trước khi tới bộ lọc.
    function callFilter(exception, headersSent = false) {
        const lines = [];
        const logger = (0, logger_1.createLogger)({ stream: new node_stream_1.Writable({ write: (chunk, _e, done) => (lines.push(String(chunk)), done()) }) });
        const sent = {};
        const response = {
            headersSent,
            status(code) {
                sent.status = code;
                return { json: (body) => void (sent.body = body) };
            },
        };
        const request = { method: 'GET', originalUrl: '/x' };
        const host = { switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }) };
        new http_exception_filter_1.HttpExceptionFilter(logger).catch(exception, host);
        return { sent, lines };
    }
    (0, vitest_1.it)('DSN-1/RZ-93: response đã gửi header thì bộ lọc ghi log nhưng không gọi response.status/json nữa', () => {
        const { sent, lines } = callFilter(new Error('late'), true);
        (0, vitest_1.expect)(sent).toEqual({});
        (0, vitest_1.expect)(lines).toHaveLength(1);
    });
    (0, vitest_1.it)('DSN-1/RZ-93: bộ lọc nhận lỗi có getter status ném lỗi hoặc Proxy ném lỗi vẫn trả 500 chuẩn và không ném ra ngoài', () => {
        const throwing = () => {
            throw new Error('boom');
        };
        const getterError = Object.defineProperty(new Error('x'), 'status', { get: throwing });
        const getterPlain = Object.defineProperty({}, 'status', { get: throwing });
        const proxy = new Proxy({}, { get: throwing, has: throwing, getPrototypeOf: throwing, ownKeys: throwing, getOwnPropertyDescriptor: throwing });
        for (const exception of [getterError, getterPlain, proxy]) {
            const { sent, lines } = callFilter(exception);
            (0, vitest_1.expect)(sent.status).toBe(500);
            (0, vitest_1.expect)(sent.body).toEqual({
                code: 'INTERNAL_ERROR',
                message: `Đã xảy ra lỗi. Mã tham chiếu: ${sent.body?.referenceId}`,
                referenceId: vitest_1.expect.stringMatching(reference_id_1.REFERENCE_ID_PATTERN),
            });
            (0, vitest_1.expect)(lines).toHaveLength(1);
        }
    });
    (0, vitest_1.it)('SPEC-4/AC-48: body chunked (không Content-Length) đúng bằng giới hạn được nhận, vượt 1 byte trả 413', async () => {
        const { base } = await startApp(100);
        const chunked = (text) => {
            const bytes = Buffer.from(text);
            const stream = node_stream_1.Readable.toWeb(node_stream_1.Readable.from([bytes.subarray(0, 10), bytes.subarray(10)]));
            return fetch(`${base}/echo`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: stream,
                duplex: 'half',
            });
        };
        const ok = await chunked(jsonOfSize(100));
        (0, vitest_1.expect)(ok.status).toBe(201);
        (0, vitest_1.expect)(await ok.json()).toEqual({ received: 100 });
        const tooLarge = await chunked(jsonOfSize(101));
        (0, vitest_1.expect)(tooLarge.status).toBe(413);
        (0, vitest_1.expect)((await tooLarge.json()).code).toBe('PAYLOAD_TOO_LARGE');
    });
});
