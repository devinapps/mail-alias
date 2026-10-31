"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONFIG_JSON_API_KEY = exports.DEFAULT_GATE_TIMEOUT_MS = exports.DEFAULT_HTTP_TIMEOUT_MS = void 0;
exports.createLiveCheckCommand = createLiveCheckCommand;
exports.createDefaultLiveCheckCommand = createDefaultLiveCheckCommand;
const config_loader_1 = require("../../common/config/config.loader");
const logger_1 = require("../../common/logging/logger");
const pool_1 = require("../../db/pool");
const release_repository_1 = require("../../ops-cli/release/release.repository");
const EXIT_OK = 0;
const EXIT_FAILURE = 1;
const EXIT_USAGE = 2;
// Giá trị do kỹ sư chọn, không lấy từ spec: hạn cho mỗi lần gọi HTTP (bao gồm cả đọc thân) và cho cổng scope. Lệnh chạy một
// lần sau mỗi lần phát hành nên 10 giây cho một gọi là đủ rộng mà không để pipeline treo.
exports.DEFAULT_HTTP_TIMEOUT_MS = 10_000;
exports.DEFAULT_GATE_TIMEOUT_MS = 60_000;
// Thân của API-90 và config.json chỉ vài chục byte; quá 64 KiB là sai hình dạng.
const MAX_BODY_BYTES = 64 * 1024;
// Khóa của `config.json` mang địa chỉ API: DSN-1/RZ-13 chỉ nêu `config.json` do CMP-16 sinh (hiện chỉ nói tới địa chỉ liên hệ),
// chưa có tên khóa cho địa chỉ backend. Tên này do người làm đặt; web-static (PLAN-1/TK-37) phải sinh đúng khóa này.
exports.CONFIG_JSON_API_KEY = 'apiUrl';
const RELEASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ENV_NAME = /^[a-z][a-z0-9-]{0,31}$/;
// Định danh hub, scope, lý do do cổng trả: chỉ in khi đúng dạng định danh ngắn (không địa chỉ email, không xuống dòng).
const SAFE_IDENTIFIER = /^[A-Za-z0-9_.-]{1,64}$/;
const USAGE = 'Usage: live-check <env> <release_id>';
const pass = (name, message) => ({ name, ok: true, ...(message ? { message } : {}) });
const fail = (name, reason) => ({ name, ok: false, reason });
const warn = (name, reason) => ({ name, ok: false, warning: true, reason });
class HttpProbe {
    fetchImpl;
    timeoutMs;
    constructor(fetchImpl, timeoutMs) {
        this.fetchImpl = fetchImpl;
        this.timeoutMs = timeoutMs;
    }
    // GET không cookie, không Authorization, không theo redirect (3xx là status như mọi status khác); lỗi mạng hay quá hạn
    // (gồm cả lúc đọc thân) thành lý do cố định, không mang thông điệp lỗi.
    async get(url, readBody) {
        const signal = AbortSignal.timeout(this.timeoutMs);
        try {
            const response = await this.fetchImpl(url, {
                method: 'GET',
                redirect: 'manual',
                headers: { accept: 'application/json' },
                signal,
            });
            if (!readBody) {
                await response.body?.cancel().catch(() => undefined);
                return { ok: true, status: response.status, body: null };
            }
            return { ok: true, status: response.status, body: await readCapped(response) };
        }
        catch {
            return { ok: false, reason: signal.aborted ? 'timeout' : 'unreachable' };
        }
    }
    // 200 và thân là một object JSON; ngoài ra là lý do cố định.
    async getJsonObject(url) {
        const fetched = await this.get(url, true);
        if (!fetched.ok)
            return { reason: fetched.reason };
        if (fetched.status !== 200)
            return { reason: 'unexpected_status' };
        if (fetched.body === null)
            return { reason: 'bad_body' };
        try {
            const parsed = JSON.parse(fetched.body);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
                return { value: parsed };
            }
        }
        catch {
            // không phải JSON
        }
        return { reason: 'bad_body' };
    }
}
// Đọc thân tới MAX_BODY_BYTES; quá thì hủy và trả null.
async function readCapped(response) {
    const reader = response.body?.getReader();
    if (!reader)
        return '';
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        total += value.byteLength;
        if (total > MAX_BODY_BYTES) {
            await reader.cancel().catch(() => undefined);
            return null;
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
}
function isBareOrigin(value) {
    if (!URL.canParse(value))
        return false;
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value;
}
function parseInvocation(args) {
    if (args.length !== 2)
        return null;
    const [env, releaseId] = args;
    if (!ENV_NAME.test(env) || !RELEASE_ID.test(releaseId))
        return null;
    return { env, releaseId };
}
function createLiveCheckCommand(deps) {
    const { logger } = deps;
    const probe = new HttpProbe(deps.fetch ?? fetch, deps.httpTimeoutMs ?? exports.DEFAULT_HTTP_TIMEOUT_MS);
    const gateTimeoutMs = deps.gateTimeoutMs ?? exports.DEFAULT_GATE_TIMEOUT_MS;
    // Địa chỉ API của môi trường = web.origin; null khi không đọc được hay không phải origin trần.
    function apiOrigin() {
        try {
            const origin = deps.webOrigin();
            return typeof origin === 'string' && isBareOrigin(origin) ? origin : null;
        }
        catch {
            return null;
        }
    }
    // (1) DSN-1/API-92: `version` của API-90 bằng `version_id` của bản `release_id` trong bảng `release` (DSN-1/DM-36).
    // Bản cần kiểm là bản pipeline truyền vào qua release_id, không suy ra từ trạng thái: lúc kiểm live chạy, bản vừa deploy còn
    // ở passed_staging (event deploy_production đi kèm kết quả kiểm) hoặc ở live_check_failed (chạy lại kiểm live).
    async function checkVersion(invocation) {
        const origin = apiOrigin();
        if (origin === null)
            return fail('version', 'config_unavailable');
        let versionId;
        try {
            const handle = deps.open();
            try {
                versionId = (await handle.store.findDigest(invocation.releaseId))?.versionId;
            }
            finally {
                await handle.close().catch(() => undefined);
            }
        }
        catch {
            return fail('version', 'store_unavailable');
        }
        if (typeof versionId !== 'string' || versionId === '')
            return fail('version', 'release_not_found');
        const fetched = await probe.getJsonObject(`${origin}/api/health/live`);
        if ('reason' in fetched)
            return fail('version', fetched.reason);
        const keys = Object.keys(fetched.value).sort();
        const { status, version } = fetched.value;
        if (keys.length !== 2 || keys[0] !== 'status' || keys[1] !== 'version' || status !== 'ok' || typeof version !== 'string') {
            return fail('version', 'bad_body');
        }
        return version === versionId ? pass('version') : fail('version', 'version_mismatch');
    }
    // (2) DSN-1/API-92: API-03 không kèm cookie phiên phải trả 401; 200 (hay bất kỳ mã nào khác) là lỗi.
    // SPEC-4/AC-06: route được bảo vệ trả 200 khi chưa đăng nhập.
    async function checkAuthSession() {
        const origin = apiOrigin();
        if (origin === null)
            return fail('auth-session', 'config_unavailable');
        const fetched = await probe.get(`${origin}/api/auth/session`, false);
        if (!fetched.ok)
            return fail('auth-session', fetched.reason);
        return fetched.status === 401 ? pass('auth-session') : fail('auth-session', 'unexpected_status');
    }
    // (3) DSN-1/API-92: `config.json` lấy từ origin web của môi trường phải có địa chỉ API đúng bằng địa chỉ backend của chính
    // môi trường, tức chính `web.origin` (so khớp chuỗi chính xác). SPEC-4/AC-07: web production gọi backend của staging.
    async function checkConfigJson() {
        const origin = apiOrigin();
        if (origin === null)
            return fail('config-json', 'config_unavailable');
        const fetched = await probe.getJsonObject(`${origin}/config.json`);
        if ('reason' in fetched)
            return fail('config-json', fetched.reason);
        const apiUrl = fetched.value[exports.CONFIG_JSON_API_KEY];
        if (apiUrl === undefined)
            return fail('config-json', 'api_url_missing');
        return apiUrl === origin ? pass('config-json') : fail('config-json', 'api_url_mismatch');
    }
    // Kiểm scope (SPEC-4/R-06, SPEC-4/AC-92): chưa nối cổng, cổng lỗi, quá hạn hay trả sai hình dạng đều là lỗi (fail-closed).
    // Mảng rỗng là "không hub nào cần kiểm" và đạt (xem hợp đồng của ScopeGate). Dòng ok:false blocking:false chỉ là cảnh báo.
    async function checkGmailScopes(invocation) {
        const name = 'scope-gmail';
        if (!deps.gmailScopeGate)
            return [fail(name, 'gate_not_wired')];
        let timer;
        const controller = new AbortController();
        let results;
        try {
            results = await Promise.race([
                deps.gmailScopeGate({ env: invocation.env, signal: controller.signal }),
                new Promise((_resolve, reject) => {
                    timer = setTimeout(() => {
                        controller.abort();
                        reject(new GateTimeout());
                    }, gateTimeoutMs);
                }),
            ]);
        }
        catch (error) {
            return [fail(name, error instanceof GateTimeout ? 'gate_timeout' : 'gate_failed')];
        }
        finally {
            clearTimeout(timer);
        }
        if (!Array.isArray(results) || !results.every(isScopeResult))
            return [fail(name, 'gate_bad_result')];
        if (results.length === 0)
            return [pass(name, 'không có hub cần kiểm')];
        return results.map((result) => {
            const label = `${name} ${identifier(result.hub)} ${identifier(result.scope)}`;
            if (result.ok === true)
                return pass(label);
            const reason = typeof result.reason === 'string' && SAFE_IDENTIFIER.test(result.reason) ? result.reason : 'unspecified';
            return result.blocking === false ? warn(label, reason) : fail(label, reason);
        });
    }
    return {
        name: 'live-check',
        usage: 'live-check <env> <release_id>',
        async run(args, io) {
            const invocation = parseInvocation(args);
            if (invocation === null) {
                io.err(USAGE);
                return EXIT_USAGE;
            }
            // Ba kiểm HTTP độc lập nên chạy song song; cổng scope chạy cùng lúc vì nó cũng có hạn riêng.
            const [version, authSession, configJson, scopes] = await Promise.all([
                checkVersion(invocation),
                checkAuthSession(),
                checkConfigJson(),
                checkGmailScopes(invocation),
            ]);
            const results = [version, authSession, configJson, ...scopes];
            for (const result of results) {
                if (result.ok)
                    io.out(`${result.name}: ${result.message ?? 'ok'}`);
                else if (result.warning)
                    io.out(`${result.name}: cảnh báo (${result.reason})`);
                else
                    io.out(`${result.name}: lỗi (${result.reason})`);
                if (!result.ok)
                    logger.warn({ check: result.name, reason: result.reason }, 'live-check: một kiểm lỗi hay cảnh báo');
            }
            const failed = results.filter((result) => !result.ok && !result.warning);
            if (failed.length === 0) {
                io.out('live-check: đạt');
                return EXIT_OK;
            }
            if (failed.some((result) => result.reason === 'gate_not_wired')) {
                io.err('live-check: kiểm scope Gmail chưa kiểm vì cổng chưa nối (DSN-1/API-93), không coi là đạt');
            }
            io.err(`live-check: lỗi ở ${failed.length} kiểm: ${failed.map((result) => result.name).join(', ')}`);
            return EXIT_FAILURE;
        },
    };
}
class GateTimeout extends Error {
}
function isScopeResult(value) {
    if (typeof value !== 'object' || value === null)
        return false;
    const { hub, scope, ok, blocking } = value;
    return (typeof hub === 'string' &&
        typeof scope === 'string' &&
        typeof ok === 'boolean' &&
        (blocking === undefined || typeof blocking === 'boolean'));
}
function identifier(value) {
    return SAFE_IDENTIFIER.test(value) ? value : '?';
}
// Dựng lệnh với phụ thuộc thật: DATABASE_URL từ môi trường (thiếu thì kiểm version lỗi, fail-closed), `web.origin` từ
// CONFIG_FILE. Chưa có cổng scope Gmail (DSN-1/API-93 thuộc PLAN sau) nên lệnh thật chưa bao giờ báo đạt: PLAN-5/TK-09 nối cổng.
function createDefaultLiveCheckCommand(env = process.env) {
    // stdout dành cho kết quả của lệnh nên log ra stderr.
    const logger = (0, logger_1.createLogger)({ stream: process.stderr }).child({ component: 'worker' });
    return createLiveCheckCommand({
        logger,
        open: () => {
            const pool = (0, pool_1.createPoolFromEnv)(env, { logger });
            return { store: new release_repository_1.PostgresReleaseRepository(pool, logger), close: () => pool.end() };
        },
        webOrigin: () => {
            if (!env.CONFIG_FILE)
                throw new Error('CONFIG_FILE missing');
            return (0, config_loader_1.loadConfig)(env.CONFIG_FILE).web.origin;
        },
    });
}
