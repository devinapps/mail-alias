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
const node_stream_1 = require("node:stream");
const vitest_1 = require("vitest");
const error_codes_1 = require("../errors/error-codes");
const http_exception_filter_1 = require("../errors/http-exception.filter");
const logger_1 = require("../logging/logger");
const alias_isolation_guard_1 = require("./alias-isolation.guard");
const guards_module_1 = require("./guards.module");
const roles_guard_1 = require("./roles.guard");
const session_guard_1 = require("./session.guard");
const ALIAS_A = { accountId: 'alias-a', role: 'alias' };
const ADMIN = { accountId: 'admin-1', role: 'admin' };
let ProbeController = class ProbeController {
    protectedRoute(request) {
        return { ok: true, accountId: (0, session_guard_1.getSession)(request)?.accountId };
    }
    publicRoute() {
        return { ok: true };
    }
    adminOnly() {
        return { ok: true };
    }
    aliasOnly() {
        return { ok: true };
    }
    anyRole() {
        return { ok: true };
    }
};
__decorate([
    (0, common_1.Get)('protected'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "protectedRoute", null);
__decorate([
    (0, session_guard_1.Public)(),
    (0, common_1.Get)('public'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "publicRoute", null);
__decorate([
    (0, roles_guard_1.Roles)('admin'),
    (0, common_1.Get)('admin-only'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "adminOnly", null);
__decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Get)('alias-only'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "aliasOnly", null);
__decorate([
    (0, common_1.Get)('any-role'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], ProbeController.prototype, "anyRole", null);
ProbeController = __decorate([
    (0, common_1.Controller)('probe')
], ProbeController);
let MailProbeController = class MailProbeController {
    inbox() {
        return { ok: true };
    }
};
__decorate([
    (0, common_1.Get)('inbox'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], MailProbeController.prototype, "inbox", null);
MailProbeController = __decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, common_1.Controller)('mail')
], MailProbeController);
const handlerCalls = [];
let ObjectProbeController = class ObjectProbeController {
    message(id) {
        handlerCalls.push(id);
        return { ok: true, id };
    }
    // Vừa @Roles('alias') vừa @IsolatedObject: admin phải nhận 404 (IC-05), không phải 403.
    mixed(id) {
        handlerCalls.push(id);
        return { ok: true, id };
    }
    // Tên tham số của decorator không khớp tham số đường dẫn.
    mismatch(id) {
        handlerCalls.push(id);
        return { ok: true, id };
    }
    file(id) {
        handlerCalls.push(id);
        return { ok: true, id };
    }
};
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)('message'),
    (0, common_1.Get)('messages/:id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], ObjectProbeController.prototype, "message", null);
__decorate([
    (0, roles_guard_1.Roles)('alias'),
    (0, alias_isolation_guard_1.IsolatedObject)('message'),
    (0, common_1.Get)('mixed/:id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], ObjectProbeController.prototype, "mixed", null);
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)('message', 'wrongName'),
    (0, common_1.Get)('mismatch/:id'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], ObjectProbeController.prototype, "mismatch", null);
__decorate([
    (0, alias_isolation_guard_1.IsolatedObject)('file', 'fileId'),
    (0, common_1.Get)('files/:fileId'),
    __param(0, (0, common_1.Param)('fileId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", void 0)
], ObjectProbeController.prototype, "file", null);
ObjectProbeController = __decorate([
    (0, common_1.Controller)('objects')
], ObjectProbeController);
function probeModule({ reader, lookup, guards }) {
    const controllers = [ProbeController, MailProbeController, ObjectProbeController];
    const tokens = [
        ...(reader ? [{ provide: session_guard_1.SESSION_READER, useValue: reader }] : []),
        ...(lookup ? [{ provide: alias_isolation_guard_1.ALIAS_OBJECT_LOOKUP, useValue: lookup }] : []),
    ];
    if (guards === undefined)
        return { module: class ProbeModule {
            }, controllers, imports: [guards_module_1.GuardsModule.register({ providers: tokens })] };
    const guardClass = { session: session_guard_1.SessionGuard, roles: roles_guard_1.RolesGuard, isolation: alias_isolation_guard_1.AliasIsolationGuard };
    return {
        module: class ProbeModule {
        },
        controllers,
        providers: [...tokens, ...guards.map((name) => ({ provide: core_1.APP_GUARD, useClass: guardClass[name] }))],
    };
}
const logChunks = [];
const logStream = new node_stream_1.Writable({
    write(chunk, _encoding, done) {
        logChunks.push(String(chunk));
        done();
    },
});
const open = [];
async function startApp(setup) {
    let RootModule = class RootModule {
    };
    RootModule = __decorate([
        (0, common_1.Module)({ imports: [probeModule(setup)] })
    ], RootModule);
    const app = await core_1.NestFactory.create(RootModule, { logger: false });
    app.useGlobalFilters(new http_exception_filter_1.HttpExceptionFilter((0, logger_1.createLogger)({ stream: logStream })));
    await app.listen(0, '127.0.0.1');
    open.push(app);
    return await app.getUrl();
}
(0, vitest_1.afterEach)(async () => {
    handlerCalls.length = 0;
    logChunks.length = 0;
    await Promise.all(open.splice(0).map((app) => app.close()));
});
async function get(base, path) {
    const response = await fetch(`${base}${path}`);
    const raw = await response.text();
    return {
        status: response.status,
        // date đổi theo giây; etag là băm của thân nên khác theo mã tham chiếu ngẫu nhiên (thân so riêng bằng withoutReferenceId).
        headers: [...response.headers.entries()].filter(([name]) => name !== 'date' && name !== 'etag').sort(),
        raw,
        json: JSON.parse(raw),
    };
}
// Mã tham chiếu là giá trị ngẫu nhiên riêng của từng phản hồi (SPEC-4/R-17); phần còn lại của thân phải trùng từng byte.
function withoutReferenceId(captured) {
    return captured.raw.replaceAll(captured.json.referenceId, 'REFERENCE');
}
const OWNED_ID = '18f3a0c2b4d5e6f7';
const OTHER_ALIAS_ID = '18f3a0c2b4d5e6f8';
const MISSING_ID = '0000000000000000';
const MALFORMED_ID = '!!!';
function ownedOnly(owned) {
    const calls = [];
    const lookup = {
        async owns(kind, aliasId, id) {
            calls.push({ kind, aliasId, id });
            return owned.has(`${aliasId}:${id}`);
        },
    };
    return { lookup, calls };
}
(0, vitest_1.describe)('guard phiên (DSN-1/CMP-14)', () => {
    (0, vitest_1.it)('CMP-14: chưa có cổng đọc phiên thì mọi route không @Public() bị từ chối 401', async () => {
        const base = await startApp({});
        for (const path of ['/probe/protected', '/probe/any-role', '/probe/admin-only', '/mail/inbox', `/objects/messages/${OWNED_ID}`]) {
            const result = await get(base, path);
            (0, vitest_1.expect)(result.status, path).toBe(401);
            (0, vitest_1.expect)(result.json.code).toBe(error_codes_1.ErrorCode.UNAUTHORIZED);
            (0, vitest_1.expect)(result.json.message).toContain(error_codes_1.STANDARD_MESSAGE);
        }
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('CMP-14: route gắn @Public() đi qua dù chưa có cổng đọc phiên', async () => {
        const base = await startApp({});
        const result = await get(base, '/probe/public');
        (0, vitest_1.expect)(result.status).toBe(200);
        (0, vitest_1.expect)(result.json).toEqual({ ok: true });
    });
    (0, vitest_1.it)('CMP-14: cổng đọc phiên không trả phiên thì 401', async () => {
        const base = await startApp({ reader: { read: async () => null } });
        const result = await get(base, '/probe/protected');
        (0, vitest_1.expect)(result.status).toBe(401);
        (0, vitest_1.expect)(result.json.code).toBe(error_codes_1.ErrorCode.UNAUTHORIZED);
    });
    (0, vitest_1.it)('CMP-14: phiên sai hình dạng (vai trò lạ, thiếu accountId) bị coi là không có phiên, 401', async () => {
        for (const bad of [{ accountId: 'x', role: 'root' }, { role: 'alias' }, { accountId: '', role: 'alias' }, 'alias', 42, {}]) {
            const base = await startApp({ reader: { read: async () => bad } });
            const result = await get(base, '/probe/protected');
            (0, vitest_1.expect)(result.status, JSON.stringify(bad)).toBe(401);
        }
    });
    (0, vitest_1.it)('CMP-14: cổng đọc phiên ném lỗi thì từ chối (không cho qua) và không lộ chi tiết lỗi', async () => {
        const base = await startApp({
            reader: {
                read: async () => {
                    throw new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2');
                },
            },
        });
        const result = await get(base, '/probe/protected');
        (0, vitest_1.expect)(result.status).toBeGreaterThanOrEqual(400);
        (0, vitest_1.expect)(result.raw).not.toMatch(/ECONNREFUSED|hunter2|10\.0\.0\.5/);
        (0, vitest_1.expect)(logChunks.join('')).not.toMatch(/ECONNREFUSED|hunter2|10\.0\.0\.5/);
        (0, vitest_1.expect)(logChunks.join('')).toContain(result.json.referenceId);
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('CMP-14: phiên hợp lệ đi qua và handler đọc được phiên của request', async () => {
        const base = await startApp({ reader: { read: async () => ALIAS_A } });
        const result = await get(base, '/probe/protected');
        (0, vitest_1.expect)(result.status).toBe(200);
        (0, vitest_1.expect)(result.json).toEqual({ ok: true, accountId: 'alias-a' });
    });
    (0, vitest_1.it)('CMP-14: cổng đọc phiên nhận chính request để tự lấy cookie, guard không đọc token nào khác', async () => {
        const seen = [];
        const base = await startApp({
            reader: {
                read: async (request) => {
                    seen.push(request.headers['x-probe'] ?? '');
                    return null;
                },
            },
        });
        await fetch(`${base}/probe/protected`, { headers: { 'x-probe': 'marker', authorization: 'Bearer abc' } });
        (0, vitest_1.expect)(seen).toEqual(['marker']);
    });
});
(0, vitest_1.describe)('guard vai trò (DSN-1/CMP-14)', () => {
    (0, vitest_1.it)('CMP-14: @Roles("admin") cho admin qua, cho alias 403 FORBIDDEN', async () => {
        const asAdmin = await get(await startApp({ reader: { read: async () => ADMIN } }), '/probe/admin-only');
        (0, vitest_1.expect)(asAdmin.status).toBe(200);
        const asAlias = await get(await startApp({ reader: { read: async () => ALIAS_A } }), '/probe/admin-only');
        (0, vitest_1.expect)(asAlias.status).toBe(403);
        (0, vitest_1.expect)(asAlias.json.code).toBe(error_codes_1.ErrorCode.FORBIDDEN);
    });
    (0, vitest_1.it)('CMP-14: @Roles("alias") (cả ở mức controller) cho alias qua, cho admin 403', async () => {
        for (const path of ['/probe/alias-only', '/mail/inbox']) {
            const asAlias = await get(await startApp({ reader: { read: async () => ALIAS_A } }), path);
            (0, vitest_1.expect)(asAlias.status, path).toBe(200);
            const asAdmin = await get(await startApp({ reader: { read: async () => ADMIN } }), path);
            (0, vitest_1.expect)(asAdmin.status, path).toBe(403);
            (0, vitest_1.expect)(asAdmin.json.code).toBe(error_codes_1.ErrorCode.FORBIDDEN);
        }
    });
    (0, vitest_1.it)('CMP-14: route không gắn @Roles không giới hạn vai trò', async () => {
        for (const session of [ALIAS_A, ADMIN]) {
            const result = await get(await startApp({ reader: { read: async () => session } }), '/probe/any-role');
            (0, vitest_1.expect)(result.status).toBe(200);
        }
    });
    (0, vitest_1.it)('CMP-14: vai trò đọc lại ở mỗi request, không nhớ từ request trước', async () => {
        let current = ADMIN;
        const base = await startApp({ reader: { read: async () => current } });
        (0, vitest_1.expect)((await get(base, '/probe/admin-only')).status).toBe(200);
        current = ALIAS_A;
        (0, vitest_1.expect)((await get(base, '/probe/admin-only')).status).toBe(403);
    });
    (0, vitest_1.it)('CMP-14: route có @Roles mà request không có phiên (guard phiên không chạy) thì 401, không cho qua', async () => {
        const base = await startApp({ guards: ['roles'] });
        const result = await get(base, '/probe/admin-only');
        (0, vitest_1.expect)(result.status).toBe(401);
        (0, vitest_1.expect)(result.json.code).toBe(error_codes_1.ErrorCode.UNAUTHORIZED);
    });
});
(0, vitest_1.describe)('guard cô lập alias (DSN-1/RZ-90, DSN-1/IC-05)', () => {
    (0, vitest_1.it)('RZ-90: đối tượng của chính alias đi qua, handler chạy một lần với id đó', async () => {
        const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const result = await get(base, `/objects/messages/${OWNED_ID}`);
        (0, vitest_1.expect)(result.status).toBe(200);
        (0, vitest_1.expect)(handlerCalls).toEqual([OWNED_ID]);
        (0, vitest_1.expect)(calls).toEqual([{ kind: 'message', aliasId: 'alias-a', id: OWNED_ID }]);
    });
    (0, vitest_1.it)('RZ-90: tra theo alias của phiên server và loại đối tượng của decorator, tên tham số tuỳ chọn', async () => {
        const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const result = await get(base, `/objects/files/${OWNED_ID}`);
        (0, vitest_1.expect)(result.status).toBe(200);
        (0, vitest_1.expect)(calls).toEqual([{ kind: 'file', aliasId: 'alias-a', id: OWNED_ID }]);
    });
    (0, vitest_1.it)('RZ-90: không sở hữu, không tồn tại và id sai định dạng trả cùng status, header và thân 404', async () => {
        const { lookup } = ownedOnly(new Set([`alias-a:${OWNED_ID}`, `alias-b:${OTHER_ALIAS_ID}`]));
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const notOwned = await get(base, `/objects/messages/${OTHER_ALIAS_ID}`);
        const missing = await get(base, `/objects/messages/${MISSING_ID}`);
        const malformed = await get(base, `/objects/messages/${encodeURIComponent(MALFORMED_ID)}`);
        for (const result of [notOwned, missing, malformed]) {
            (0, vitest_1.expect)(result.status).toBe(404);
            (0, vitest_1.expect)(result.json.code).toBe(error_codes_1.ErrorCode.NOT_FOUND);
        }
        (0, vitest_1.expect)(missing.headers).toEqual(notOwned.headers);
        (0, vitest_1.expect)(malformed.headers).toEqual(notOwned.headers);
        (0, vitest_1.expect)(withoutReferenceId(missing)).toBe(withoutReferenceId(notOwned));
        (0, vitest_1.expect)(withoutReferenceId(malformed)).toBe(withoutReferenceId(notOwned));
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('RZ-90: không bao giờ 403 và thân không chứa id, loại đối tượng hay tên alias khác', async () => {
        const { lookup } = ownedOnly(new Set([`alias-b:${OTHER_ALIAS_ID}`]));
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const result = await get(base, `/objects/files/${OTHER_ALIAS_ID}`);
        (0, vitest_1.expect)(result.status).not.toBe(403);
        (0, vitest_1.expect)(result.raw).not.toContain(OTHER_ALIAS_ID);
        (0, vitest_1.expect)(result.raw).not.toContain('alias-b');
        (0, vitest_1.expect)(result.raw).not.toContain('file');
    });
    (0, vitest_1.it)('IC-05: id dài quá mức được trả 404 như id sai định dạng mà không gọi tra cứu', async () => {
        const { lookup, calls } = ownedOnly(new Set());
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const reference = await get(base, `/objects/messages/${MISSING_ID}`);
        const huge = await get(base, `/objects/messages/${'a'.repeat(5000)}`);
        (0, vitest_1.expect)(huge.status).toBe(404);
        (0, vitest_1.expect)(huge.headers).toEqual(reference.headers);
        (0, vitest_1.expect)(withoutReferenceId(huge)).toBe(withoutReferenceId(reference));
        (0, vitest_1.expect)(calls.map((call) => call.id)).toEqual([MISSING_ID]);
    });
    (0, vitest_1.it)('IC-05: phiên admin (không có hộp thư) qua guard cô lập cũng nhận cùng 404', async () => {
        const { lookup, calls } = ownedOnly(new Set([`admin-1:${OWNED_ID}`]));
        const base = await startApp({ reader: { read: async () => ADMIN }, lookup, guards: ['session', 'isolation'] });
        const result = await get(base, `/objects/messages/${OWNED_ID}`);
        (0, vitest_1.expect)(result.status).toBe(404);
        (0, vitest_1.expect)(calls).toEqual([]);
    });
    (0, vitest_1.it)('RZ-90: thiếu cổng tra cứu sở hữu thì từ chối (không cho qua), handler không chạy', async () => {
        const base = await startApp({ reader: { read: async () => ALIAS_A } });
        const result = await get(base, `/objects/messages/${OWNED_ID}`);
        (0, vitest_1.expect)(result.status).toBeGreaterThanOrEqual(400);
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('RZ-90: tra cứu ném lỗi thì từ chối và không lộ chi tiết lỗi', async () => {
        const lookup = {
            async owns() {
                throw new Error(`relation "alias_message_state" does not exist ECONNREFUSED password=hunter2 id=${OWNED_ID}`);
            },
        };
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const result = await get(base, `/objects/messages/${OWNED_ID}`);
        (0, vitest_1.expect)(result.status).toBeGreaterThanOrEqual(400);
        (0, vitest_1.expect)(result.raw).not.toMatch(/alias_message_state|hunter2/);
        const log = logChunks.join('');
        (0, vitest_1.expect)(log).toContain(result.json.referenceId);
        for (const secret of ['hunter2', 'ECONNREFUSED', OWNED_ID, 'alias_message_state'])
            (0, vitest_1.expect)(log, secret).not.toContain(secret);
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('RZ-90: route không gắn @IsolatedObject không bị guard cô lập chặn', async () => {
        const { lookup, calls } = ownedOnly(new Set());
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        (0, vitest_1.expect)((await get(base, '/probe/any-role')).status).toBe(200);
        (0, vitest_1.expect)(calls).toEqual([]);
    });
    (0, vitest_1.it)('RZ-90: cổng tra trả giá trị khác true (1, {}, "true") thì từ chối 404, handler không chạy', async () => {
        for (const truthy of [1, {}, 'true', [true]]) {
            const lookup = { owns: async () => truthy };
            const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
            const result = await get(base, `/objects/messages/${OWNED_ID}`);
            (0, vitest_1.expect)(result.status, JSON.stringify(truthy)).toBe(404);
        }
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('IC-05: tên param của decorator không khớp route thì 404 an toàn, không gọi tra cứu, handler không chạy', async () => {
        const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const result = await get(base, `/objects/mismatch/${OWNED_ID}`);
        (0, vitest_1.expect)(result.status).toBe(404);
        (0, vitest_1.expect)(result.json.code).toBe(error_codes_1.ErrorCode.NOT_FOUND);
        (0, vitest_1.expect)(calls).toEqual([]);
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('IC-05: id dài đúng 256 ký tự được tra, 257 ký tự bị 404 mà không tra', async () => {
        const id256 = 'a'.repeat(256);
        const { lookup, calls } = ownedOnly(new Set([`alias-a:${id256}`]));
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        (0, vitest_1.expect)((await get(base, `/objects/messages/${id256}`)).status).toBe(200);
        (0, vitest_1.expect)((await get(base, `/objects/messages/${'a'.repeat(257)}`)).status).toBe(404);
        (0, vitest_1.expect)(calls.map((call) => call.id)).toEqual([id256]);
    });
    (0, vitest_1.it)('RZ-90: app chỉ có guard cô lập, không có phiên trên request, thì 401 và không tra cứu', async () => {
        const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
        const base = await startApp({ lookup, guards: ['isolation'] });
        const result = await get(base, `/objects/messages/${OWNED_ID}`);
        (0, vitest_1.expect)(result.status).toBe(401);
        (0, vitest_1.expect)(result.json.code).toBe(error_codes_1.ErrorCode.UNAUTHORIZED);
        (0, vitest_1.expect)(calls).toEqual([]);
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('IC-05: lỗi NotFound là một dạng duy nhất, mỗi lần tạo cùng code, status và details', () => {
        const first = (0, alias_isolation_guard_1.aliasObjectNotFound)();
        const second = (0, alias_isolation_guard_1.aliasObjectNotFound)();
        (0, vitest_1.expect)(first).not.toBe(second);
        (0, vitest_1.expect)(first.getStatus()).toBe(404);
        (0, vitest_1.expect)(first.code).toBe(error_codes_1.ErrorCode.NOT_FOUND);
        (0, vitest_1.expect)(first.details).toBeUndefined();
        (0, vitest_1.expect)([second.getStatus(), second.code, second.details]).toEqual([first.getStatus(), first.code, first.details]);
    });
});
(0, vitest_1.describe)('GuardsModule: thứ tự guard xuất chính thức (DSN-1/RZ-06, RZ-16, RZ-90, IC-05)', () => {
    (0, vitest_1.it)('IC-05: admin vào route vừa @Roles("alias") vừa @IsolatedObject nhận 404 cùng thân như id không tồn tại, không phải 403', async () => {
        const { lookup, calls } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
        const adminBase = await startApp({ reader: { read: async () => ADMIN }, lookup });
        const asAdmin = await get(adminBase, `/objects/mixed/${OWNED_ID}`);
        const aliasBase = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        const missing = await get(aliasBase, `/objects/mixed/${MISSING_ID}`);
        (0, vitest_1.expect)(asAdmin.status).toBe(404);
        (0, vitest_1.expect)(asAdmin.json.code).toBe(error_codes_1.ErrorCode.NOT_FOUND);
        (0, vitest_1.expect)(asAdmin.headers).toEqual(missing.headers);
        (0, vitest_1.expect)(withoutReferenceId(asAdmin)).toBe(withoutReferenceId(missing));
        (0, vitest_1.expect)(calls.map((call) => call.aliasId)).toEqual(['alias-a']);
        (0, vitest_1.expect)(handlerCalls).toEqual([]);
    });
    (0, vitest_1.it)('IC-05: alias sở hữu đi qua cả ba guard trên route vừa @Roles("alias") vừa @IsolatedObject', async () => {
        const { lookup } = ownedOnly(new Set([`alias-a:${OWNED_ID}`]));
        const base = await startApp({ reader: { read: async () => ALIAS_A }, lookup });
        (0, vitest_1.expect)((await get(base, `/objects/mixed/${OWNED_ID}`)).status).toBe(200);
    });
    (0, vitest_1.it)('RZ-16: route @Roles("alias") không có @IsolatedObject, admin vẫn nhận 403', async () => {
        const { lookup } = ownedOnly(new Set());
        const base = await startApp({ reader: { read: async () => ADMIN }, lookup });
        for (const path of ['/probe/alias-only', '/mail/inbox']) {
            const result = await get(base, path);
            (0, vitest_1.expect)(result.status, path).toBe(403);
            (0, vitest_1.expect)(result.json.code).toBe(error_codes_1.ErrorCode.FORBIDDEN);
        }
    });
    (0, vitest_1.it)('RZ-06: GuardsModule mặc định bảo vệ mọi route (không có cổng đọc phiên thì 401), chỉ @Public() được miễn', async () => {
        const base = await startApp({});
        (0, vitest_1.expect)((await get(base, '/probe/any-role')).status).toBe(401);
        (0, vitest_1.expect)((await get(base, `/objects/mixed/${OWNED_ID}`)).status).toBe(401);
        (0, vitest_1.expect)((await get(base, '/probe/public')).status).toBe(200);
    });
});
