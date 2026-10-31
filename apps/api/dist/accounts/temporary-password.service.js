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
exports.TemporaryPasswordService = exports.RESET_AUDIT = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const auth_messages_1 = require("../auth/auth.messages");
const client_ip_1 = require("../auth/client-ip");
const login_throttle_service_1 = require("../auth/login-throttle.service");
const password_hasher_1 = require("../auth/password-hasher");
const password_policy_1 = require("../auth/password-policy");
const session_service_1 = require("../auth/session.service");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const account_repository_1 = require("./account.repository");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNKNOWN_SOURCE = '0.0.0.0';
// Tên loại sự kiện audit của việc admin đặt lại mật khẩu (SPEC-1/R-19): do người làm đặt.
exports.RESET_AUDIT = { action: 'password_reset', success: 'success' };
const notFound = () => new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
let TemporaryPasswordService = class TemporaryPasswordService {
    pool;
    clock;
    accounts;
    hasher;
    sessions;
    throttle;
    audit;
    constructor(pool, clock, accounts, hasher, sessions, throttle, audit) {
        this.pool = pool;
        this.clock = clock;
        this.accounts = accounts;
        this.hasher = hasher;
        this.sessions = sessions;
        this.throttle = throttle;
        this.audit = audit;
    }
    // SPEC-1/R-14, DSN-1/RZ-14, API-08: thứ tự lỗi: chính mình (403), chính sách (400), không tồn tại (404). Không kiểm state của đích.
    async set(actorId, targetId, temporaryPassword, sourceIp) {
        if (targetId === actorId)
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.FORBIDDEN, 403);
        const violations = (0, password_policy_1.validatePasswordPolicy)(temporaryPassword);
        if (violations.length > 0)
            throw (0, auth_messages_1.passwordPolicyViolated)(violations);
        const [actor, target] = UUID.test(targetId) ? await Promise.all([this.accounts.findById(actorId), this.accounts.findById(targetId)]) : [null, null];
        if (actor === null || target === null)
            throw notFound();
        const hash = await this.hasher.hash(temporaryPassword);
        const source = (0, client_ip_1.normalizeIp)(sourceIp) ?? UNKNOWN_SOURCE;
        const key = target.address.slice(0, 512);
        await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            // Thứ tự khóa của DSN-1/RZ-12: khóa tư vấn tài khoản (qua clearAccountLock) rồi mới FOR UPDATE dòng account; hai admin đồng thời được
            // tuần tự hóa ở đây, lần ghi sau thắng và cả hai dòng thông báo còn.
            await this.throttle.clearAccountLock(tx, key);
            const { rowCount } = await tx.query('SELECT 1 FROM account WHERE id = $1 FOR UPDATE', [target.id]);
            if (rowCount !== 1)
                throw notFound();
            const at = this.clock.now();
            await this.accounts.setPassword(tx, target.id, hash, true);
            await this.sessions.endAll(tx, target.id);
            await tx.query('INSERT INTO password_reset_notice (account_id, admin_id, admin_address, at) VALUES ($1, $2, $3, $4)', [target.id, actor.id, actor.address, at]);
            await tx.query("INSERT INTO security_history (account_id, kind, actor, at, source_ip) VALUES ($1, 'password_reset', $2, $3, $4)", [target.id, actor.address, at, source]);
            await this.audit.append({ actor: actor.address, target: target.address, sourceIp: source === UNKNOWN_SOURCE ? null : source, action: exports.RESET_AUDIT.action, result: exports.RESET_AUDIT.success }, tx);
        });
    }
};
exports.TemporaryPasswordService = TemporaryPasswordService;
exports.TemporaryPasswordService = TemporaryPasswordService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __metadata("design:paramtypes", [Function, Object, account_repository_1.AccountRepository,
        password_hasher_1.PasswordHasher,
        session_service_1.SessionService,
        login_throttle_service_1.LoginThrottleService,
        audit_service_1.AuditService])
], TemporaryPasswordService);
