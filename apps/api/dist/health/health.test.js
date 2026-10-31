"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
require("reflect-metadata");
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const node_stream_1 = require("node:stream");
const vitest_1 = require("vitest");
const db_module_1 = require("../db/db.module");
const reference_id_1 = require("../common/errors/reference-id");
const logger_1 = require("../common/logging/logger");
const health_controller_1 = require("./health.controller");
const health_module_1 = require("./health.module");
const LIVE_PATH = '/api/health/live';
// Ghép lúc chạy để không có literal chuỗi kết nối trong mã.
const SECRET_URL = ['postgres:', '//app:', 'hunter2-secret', '@db.internal:5432/mail'].join('');
// Pool giả có sức chứa hữu hạn: connect() báo cạn khi mọi kết nối đang bị giữ, release(x) ghi lại đối số
// (true hoặc lỗi = hủy kết nối, rỗng = trả về pool) và ném lỗi nếu trả hai lần như pg.
function fakePool(query, capacity = 2) {
    let busy = 0;
    const releases = [];
    return {
        pool: {
            connect: async () => {
                if (busy >= capacity)
                    throw new Error('pool cạn');
                busy += 1;
                let released = false;
                return {
                    query,
                    release: (destroy) => {
                        if (released)
                            throw new Error('release hai lần');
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
const apps = [];
(0, vitest_1.afterEach)(async () => {
    vitest_1.vi.useRealTimers();
    vitest_1.vi.unstubAllEnvs();
    await Promise.all(apps.splice(0).map((app) => app.close()));
});
function memoryStream() {
    const chunks = [];
    const stream = new node_stream_1.Writable({
        write(chunk, _encoding, callback) {
            chunks.push(String(chunk));
            callback();
        },
    });
    return { stream, lines: () => chunks.join('').split('\n').filter(Boolean) };
}
async function start(module) {
    const app = await core_1.NestFactory.create(module, { logger: false });
    apps.push(app);
    await app.listen(0, '127.0.0.1');
    return await app.getUrl();
}
// Module chỉ có controller với phụ thuộc giả; không có SessionGuard nên mọi 200 đến từ việc không đòi phiên.
function controllerModule(options) {
    let TestModule = class TestModule {
    };
    TestModule = __decorate([
        (0, common_1.Module)({
            controllers: [health_controller_1.HealthController],
            providers: [
                { provide: db_module_1.PG_POOL, useValue: options.pool ?? fakePool(options.query).pool },
                { provide: health_controller_1.RELEASE_VERSION, useValue: options.version },
                { provide: health_controller_1.HEALTH_DB_TIMEOUT_MS, useValue: options.timeoutMs ?? 1_000 },
                { provide: health_controller_1.HEALTH_LOGGER, useValue: (0, logger_1.createLogger)({ stream: options.log ?? memoryStream().stream }) },
            ],
        })
    ], TestModule);
    return TestModule;
}
(0, vitest_1.describe)('GET /api/health/live', () => {
    (0, vitest_1.it)('SPEC-1/AC-110: không phiên, DB kết nối được thì 200 với đúng hai trường status và version', async () => {
        const query = vitest_1.vi.fn().mockResolvedValue({ rows: [{ ok: 1 }] });
        const url = await start(controllerModule({ query, version: 'abc123def' }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(200);
        const body = await response.json();
        (0, vitest_1.expect)(body).toEqual({ status: 'ok', version: 'abc123def' });
        (0, vitest_1.expect)(Object.keys(body).sort()).toEqual(['status', 'version']);
        (0, vitest_1.expect)(query).toHaveBeenCalledTimes(1);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: DB không kết nối được thì 503 chỉ có status unavailable; reference ID chỉ ghi log, không lộ chuỗi kết nối hay lỗi DB', async () => {
        const log = memoryStream();
        const query = vitest_1.vi.fn().mockRejectedValue(new Error(`connect ECONNREFUSED ${SECRET_URL}`));
        const url = await start(controllerModule({ query, version: 'abc123def', log: log.stream }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        const text = await response.text();
        (0, vitest_1.expect)(JSON.parse(text)).toEqual({ status: 'unavailable' });
        (0, vitest_1.expect)(text).not.toContain('abc123def');
        const entries = log.lines().map((line) => JSON.parse(line));
        (0, vitest_1.expect)(entries).toHaveLength(1);
        (0, vitest_1.expect)(entries[0]?.referenceId).toMatch(reference_id_1.REFERENCE_ID_PATTERN);
        (0, vitest_1.expect)(entries[0]?.route).toBe(`GET ${LIVE_PATH}`);
        (0, vitest_1.expect)(text).not.toContain(String(entries[0]?.referenceId));
        (0, vitest_1.expect)(log.lines().join('\n')).not.toContain('hunter2-secret');
        (0, vitest_1.expect)(log.lines().join('\n')).not.toContain('ECONNREFUSED');
    });
    (0, vitest_1.it)('SPEC-1/AC-110: DB treo thì quá timeout ngắn trả 503, không chờ mãi', async () => {
        const query = vitest_1.vi.fn().mockReturnValue(new Promise(() => { }));
        const url = await start(controllerModule({ query, version: 'abc123def', timeoutMs: 30 }));
        const startedAt = performance.now();
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        (0, vitest_1.expect)(await response.json()).toEqual({ status: 'unavailable' });
        (0, vitest_1.expect)(performance.now() - startedAt).toBeLessThan(1_000);
    });
    vitest_1.it.each([undefined, '', '   '])('SPEC-1/AC-110: thiếu RELEASE_VERSION (%j) thì không báo bản nào: 503, không trả version rỗng', async (version) => {
        const query = vitest_1.vi.fn().mockResolvedValue({ rows: [{ ok: 1 }] });
        const url = await start(controllerModule({ query, version }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        (0, vitest_1.expect)(await response.json()).toEqual({ status: 'unavailable' });
    });
    (0, vitest_1.it)('SPEC-1/AC-110: HealthModule nối pool dùng chung và đọc version từ biến RELEASE_VERSION', async () => {
        vitest_1.vi.stubEnv('RELEASE_VERSION', 'sha-from-env');
        const query = vitest_1.vi.fn().mockResolvedValue({ rows: [{ ok: 1 }] });
        let FakeDbModule = class FakeDbModule {
        };
        FakeDbModule = __decorate([
            (0, common_1.Global)(),
            (0, common_1.Module)({ providers: [{ provide: db_module_1.PG_POOL, useValue: fakePool(query).pool }], exports: [db_module_1.PG_POOL] })
        ], FakeDbModule);
        let RootModule = class RootModule {
        };
        RootModule = __decorate([
            (0, common_1.Module)({ imports: [FakeDbModule, health_module_1.HealthModule] })
        ], RootModule);
        const url = await start(RootModule);
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(200);
        (0, vitest_1.expect)(await response.json()).toEqual({ status: 'ok', version: 'sha-from-env' });
    });
});
function logEntries(log) {
    return log.lines().map((line) => JSON.parse(line));
}
(0, vitest_1.describe)('GET /api/health/live: nguyên nhân 503 trong log', () => {
    const MSG_VERSION = 'health check failed: RELEASE_VERSION missing';
    const MSG_TIMEOUT = 'health check failed: database timeout';
    const MSG_DB_ERROR = 'health check failed: database error';
    async function failingCall(options) {
        const log = memoryStream();
        const url = await start(controllerModule({ ...options, log: log.stream }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        (0, vitest_1.expect)(await response.json()).toEqual({ status: 'unavailable' });
        const entries = logEntries(log);
        (0, vitest_1.expect)(entries).toHaveLength(1);
        (0, vitest_1.expect)(log.lines().join('\n')).not.toContain('hunter2-secret');
        return entries[0];
    }
    (0, vitest_1.it)('SPEC-1/AC-110: log msg riêng khi thiếu RELEASE_VERSION', async () => {
        const query = vitest_1.vi.fn().mockResolvedValue({ rows: [] });
        const entry = await failingCall({ query, version: undefined });
        (0, vitest_1.expect)(entry?.msg).toBe(MSG_VERSION);
        (0, vitest_1.expect)(query).not.toHaveBeenCalled();
    });
    (0, vitest_1.it)('SPEC-1/AC-110: log msg riêng khi DB quá timeout', async () => {
        const query = vitest_1.vi.fn().mockReturnValue(new Promise(() => { }));
        const entry = await failingCall({ query, version: 'v1', timeoutMs: 20 });
        (0, vitest_1.expect)(entry?.msg).toBe(MSG_TIMEOUT);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: log msg riêng khi DB báo lỗi, không lộ chuỗi kết nối', async () => {
        const query = vitest_1.vi.fn().mockRejectedValue(new Error(`connect ECONNREFUSED ${SECRET_URL}`));
        const entry = await failingCall({ query, version: 'v1' });
        (0, vitest_1.expect)(entry?.msg).toBe(MSG_DB_ERROR);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: không lấy được kết nối từ pool cũng là lỗi DB, không lộ thông điệp lỗi', async () => {
        const pool = { connect: () => Promise.reject(new Error(`password authentication failed ${SECRET_URL}`)) };
        const log = memoryStream();
        const url = await start(controllerModule({ query: vitest_1.vi.fn(), pool, version: 'v1', log: log.stream }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        (0, vitest_1.expect)(logEntries(log)[0]?.msg).toBe(MSG_DB_ERROR);
        (0, vitest_1.expect)(log.lines().join('\n')).not.toContain('hunter2-secret');
    });
});
(0, vitest_1.describe)('GET /api/health/live: kết nối pool', () => {
    const never = () => new Promise(() => { });
    (0, vitest_1.it)('SPEC-1/AC-110: truy vấn treo quá hạn thì kết nối bị hủy (release với true), không trả lại pool', async () => {
        const fake = fakePool(never);
        const url = await start(controllerModule({ query: never, pool: fake.pool, version: 'v1', timeoutMs: 20 }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        (0, vitest_1.expect)(fake.releases).toEqual([true]);
        (0, vitest_1.expect)(fake.busy()).toBe(0);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: pool 2 kết nối không cạn sau 10 lần gọi liên tiếp với truy vấn treo', async () => {
        const fake = fakePool(never, 2);
        const url = await start(controllerModule({ query: never, pool: fake.pool, version: 'v1', timeoutMs: 10 }));
        for (let i = 0; i < 10; i += 1) {
            const response = await fetch(`${url}${LIVE_PATH}`);
            (0, vitest_1.expect)(response.status).toBe(503);
        }
        (0, vitest_1.expect)(fake.releases).toHaveLength(10);
        (0, vitest_1.expect)(fake.releases.every((destroy) => destroy === true)).toBe(true);
        (0, vitest_1.expect)(fake.busy()).toBe(0);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: truy vấn báo lỗi thì kết nối cũng bị hủy', async () => {
        const query = () => Promise.reject(new Error('boom'));
        const fake = fakePool(query);
        const url = await start(controllerModule({ query, pool: fake.pool, version: 'v1' }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        (0, vitest_1.expect)(fake.releases).toEqual([true]);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: truy vấn đạt thì kết nối được trả lại pool bình thường (release không đối số)', async () => {
        const query = () => Promise.resolve({ rows: [] });
        const fake = fakePool(query);
        const url = await start(controllerModule({ query, pool: fake.pool, version: 'v1' }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(200);
        (0, vitest_1.expect)(fake.releases).toEqual([undefined]);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: connect() trả muộn sau khi đã quá hạn thì kết nối đó bị hủy ngay', async () => {
        let grant = () => { };
        const releases = [];
        const pool = { connect: () => new Promise((resolve) => (grant = resolve)) };
        const url = await start(controllerModule({ query: never, pool, version: 'v1', timeoutMs: 20 }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(503);
        grant({ query: never, release: (destroy) => releases.push(destroy) });
        await new Promise((resolve) => setTimeout(resolve, 10));
        (0, vitest_1.expect)(releases).toEqual([true]);
    });
});
(0, vitest_1.describe)('HealthController: dọn timer và lỗi muộn', () => {
    function direct(pool, version, timeoutMs) {
        const status = vitest_1.vi.fn();
        const controller = new health_controller_1.HealthController(pool, version, timeoutMs, (0, logger_1.createLogger)({ stream: memoryStream().stream }));
        return { call: () => controller.live({ status }), status };
    }
    (0, vitest_1.it)('SPEC-1/AC-110: gọi đạt xong thì không còn timer nào', async () => {
        vitest_1.vi.useFakeTimers();
        const query = () => Promise.resolve({ rows: [] });
        const { call } = direct(fakePool(query).pool, 'v1', 1_000);
        await (0, vitest_1.expect)(call()).resolves.toEqual({ status: 'ok', version: 'v1' });
        (0, vitest_1.expect)(vitest_1.vi.getTimerCount()).toBe(0);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: gọi lỗi DB xong thì không còn timer nào', async () => {
        vitest_1.vi.useFakeTimers();
        const query = () => Promise.reject(new Error('boom'));
        const { call } = direct(fakePool(query).pool, 'v1', 1_000);
        await (0, vitest_1.expect)(call()).resolves.toEqual({ status: 'unavailable' });
        (0, vitest_1.expect)(vitest_1.vi.getTimerCount()).toBe(0);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: gọi quá hạn xong thì không còn timer nào', async () => {
        vitest_1.vi.useFakeTimers();
        const { call, status } = direct(fakePool(() => new Promise(() => { })).pool, 'v1', 1_000);
        const result = call();
        await vitest_1.vi.advanceTimersByTimeAsync(1_000);
        await (0, vitest_1.expect)(result).resolves.toEqual({ status: 'unavailable' });
        (0, vitest_1.expect)(status).toHaveBeenCalledWith(503);
        (0, vitest_1.expect)(vitest_1.vi.getTimerCount()).toBe(0);
    });
    (0, vitest_1.it)('SPEC-1/AC-110: truy vấn reject sau khi đã quá hạn không gây unhandledRejection', async () => {
        vitest_1.vi.useFakeTimers();
        let fail = () => { };
        const query = () => new Promise((_resolve, reject) => (fail = reject));
        const unhandled = [];
        const onUnhandled = (reason) => unhandled.push(reason);
        process.on('unhandledRejection', onUnhandled);
        try {
            const { call } = direct(fakePool(query).pool, 'v1', 1_000);
            const result = call();
            await vitest_1.vi.advanceTimersByTimeAsync(1_000);
            await result;
            fail(new Error('muộn'));
            vitest_1.vi.useRealTimers();
            await new Promise((resolve) => setImmediate(resolve));
            await new Promise((resolve) => setImmediate(resolve));
        }
        finally {
            process.off('unhandledRejection', onUnhandled);
        }
        (0, vitest_1.expect)(unhandled).toEqual([]);
    });
});
(0, vitest_1.describe)('GET /api/health/live: giá trị version', () => {
    // Chọn: trả nguyên văn giá trị RELEASE_VERSION, kể cả khoảng trắng hai đầu; trim chỉ dùng để phát hiện giá trị rỗng.
    // Lý do: monitor và live-check so version với artifact đã qua staging (SPEC-4/DF-01), nên không được tự sửa giá trị.
    (0, vitest_1.it)('SPEC-1/AC-110: version hợp lệ được trả nguyên bản, không bị trim', async () => {
        const query = vitest_1.vi.fn().mockResolvedValue({ rows: [] });
        const url = await start(controllerModule({ query, version: ' abc ' }));
        const response = await fetch(`${url}${LIVE_PATH}`);
        (0, vitest_1.expect)(response.status).toBe(200);
        (0, vitest_1.expect)(await response.json()).toEqual({ status: 'ok', version: ' abc ' });
    });
});
