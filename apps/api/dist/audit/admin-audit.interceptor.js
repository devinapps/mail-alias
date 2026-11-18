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
exports.AdminAuditFilter = exports.AdminAuditInterceptor = exports.AUDIT_ACTION_KEY = void 0;
exports.adminAuditFilterFor = adminAuditFilterFor;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const rxjs_1 = require("rxjs");
const client_ip_1 = require("../auth/client-ip");
const error_codes_1 = require("../common/errors/error-codes");
const http_exception_filter_1 = require("../common/errors/http-exception.filter");
const session_guard_1 = require("../common/guards/session.guard");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const audit_service_1 = require("./audit.service");
// DSN-1/RZ-44, SPEC-2/R-23: mỗi route /api/admin của SPEC-2 gắn @AuditAction(tên) tạo đúng một bản ghi audit ở nhánh thành công và ở mọi nhánh bị từ chối.
// Nest chạy guard TRƯỚC interceptor nên interceptor không thấy 401, 403 do guard: nhánh lỗi (guard, validation, route) đi qua bộ lọc lỗi gắn cùng decorator.
// Route tự ghi audit bằng AuditService (các route của PLAN-2) thì KHÔNG gắn decorator, để không ghi hai dòng.
exports.AUDIT_ACTION_KEY = 'mailAlias:audit-action';
// Người gọi chưa có phiên (401): không có tài khoản nào để nêu.
const ANONYMOUS_ACTOR = 'anonymous';
const SUCCESS_RESULT = 'success';
// Cùng giới hạn của AuditService (512 ký tự cho actor và target; 64 cho result).
const MAX_TEXT = 512;
const MAX_RESULT = 64;
const AUDITED = Symbol('mailAlias:admin-audited');
const clientIp = new client_ip_1.ClientIpResolver();
// PostgreSQL text không nhận NUL, AuditService từ chối chuỗi quá dài: cắt để giá trị người gọi gửi lên không biến thành mất bản ghi.
const clean = (value) => value.replaceAll('\0', '').slice(0, MAX_TEXT);
function resultOf(exception) {
    let code = error_codes_1.ErrorCode.INTERNAL_ERROR;
    try {
        if (exception instanceof error_codes_1.AppError)
            code = exception.code;
        else if (exception instanceof common_1.HttpException)
            code = (0, error_codes_1.errorCodeForStatus)(exception.getStatus());
    }
    catch {
        // đối tượng lỗi hỏng: ghi như lỗi bất ngờ
    }
    return code.toLowerCase().slice(0, MAX_RESULT);
}
class AdminAuditWriter {
    audit;
    pool;
    logger = (0, logger_1.createLogger)().child({ component: 'admin-audit' });
    constructor(audit, pool) {
        this.audit = audit;
        this.pool = pool;
    }
    // Đúng một lần cho mỗi request (cờ trên request chặn lần hai kể cả khi decorator gắn ở cả controller và method). Không bao giờ ném: lỗi ghi audit
    // chỉ được log (SQLSTATE, không nội dung), không thay đổi kết quả của route.
    async write(request, meta, result) {
        const marked = request;
        if (marked[AUDITED])
            return;
        marked[AUDITED] = true;
        try {
            const actor = await this.actorOf(request);
            await this.audit.append({ actor, target: this.targetOf(request, meta, actor), sourceIp: clientIp.resolve(request), action: meta.action, result });
        }
        catch (error) {
            try {
                this.logger.error({ action: meta.action, err: error instanceof Error ? error : undefined }, 'Không ghi được audit của thao tác quản trị');
            }
            catch {
                // log hỏng không được làm mất phản hồi
            }
        }
    }
    // Actor là địa chỉ của tài khoản (cùng mẫu của các route PLAN-2), không phải id; không tra được thì dùng id phiên.
    async actorOf(request) {
        const session = (0, session_guard_1.getSession)(request);
        if (session === undefined)
            return ANONYMOUS_ACTOR;
        try {
            const { rows } = await this.pool.query('SELECT address FROM account WHERE id = $1', [session.accountId]);
            return rows[0]?.address ?? session.accountId;
        }
        catch {
            return session.accountId;
        }
    }
    targetOf(request, meta, actor) {
        const view = request;
        let chosen;
        try {
            chosen = meta.target?.(view);
        }
        catch {
            chosen = undefined;
        }
        if (typeof chosen !== 'string' || clean(chosen).trim() === '')
            chosen = view.params?.id;
        return typeof chosen === 'string' && clean(chosen).trim() !== '' ? clean(chosen) : actor;
    }
}
// Nhánh thành công. Lỗi (từ route hay pipe) đi tiếp tới bộ lọc lỗi, không ghi ở đây.
let AdminAuditInterceptor = class AdminAuditInterceptor {
    reflector;
    writer;
    constructor(reflector, audit, pool) {
        this.reflector = reflector;
        this.writer = new AdminAuditWriter(audit, pool);
    }
    intercept(context, next) {
        const meta = this.reflector.getAllAndOverride(exports.AUDIT_ACTION_KEY, [context.getHandler(), context.getClass()]);
        if (meta === undefined || context.getType() !== 'http')
            return next.handle();
        const request = context.switchToHttp().getRequest();
        // Ghi xong mới trả kết quả cho client: một bản ghi đã có khi phản hồi tới nơi.
        return next.handle().pipe((0, rxjs_1.mergeMap)(async (value) => {
            await this.writer.write(request, meta, SUCCESS_RESULT);
            return value;
        }));
    }
};
exports.AdminAuditInterceptor = AdminAuditInterceptor;
exports.AdminAuditInterceptor = AdminAuditInterceptor = __decorate([
    (0, common_1.Injectable)(),
    __param(2, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [core_1.Reflector,
        audit_service_1.AuditService, Function])
], AdminAuditInterceptor);
// Nhánh bị từ chối: guard (401, 403), validation (400), route (4xx, 5xx). Bộ lọc của route thay bộ lọc toàn cục nên kế thừa HttpExceptionFilter để phản hồi
// vẫn là thân lỗi chuẩn (DSN-1/RZ-93). Host của bộ lọc không có handler nên tên hành động đi theo lớp con do decorator tạo (adminAuditFilterFor).
let AdminAuditFilter = class AdminAuditFilter extends http_exception_filter_1.HttpExceptionFilter {
    writer;
    constructor(audit, pool) {
        super((0, logger_1.createLogger)());
        this.writer = new AdminAuditWriter(audit, pool);
    }
    async catch(exception, host) {
        if (host.getType() === 'http')
            await this.writer.write(host.switchToHttp().getRequest(), this.meta, resultOf(exception));
        super.catch(exception, host);
    }
};
exports.AdminAuditFilter = AdminAuditFilter;
exports.AdminAuditFilter = AdminAuditFilter = __decorate([
    (0, common_1.Catch)(),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [audit_service_1.AuditService, Function])
], AdminAuditFilter);
function adminAuditFilterFor(meta) {
    let BoundAdminAuditFilter = class BoundAdminAuditFilter extends AdminAuditFilter {
        meta = meta;
    };
    BoundAdminAuditFilter = __decorate([
        (0, common_1.Catch)(),
        (0, common_1.Injectable)()
    ], BoundAdminAuditFilter);
    return BoundAdminAuditFilter;
}
