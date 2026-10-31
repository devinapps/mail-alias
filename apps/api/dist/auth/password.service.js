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
exports.PasswordService = exports.PASSWORD_AUDIT = void 0;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const audit_service_1 = require("../audit/audit.service");
const session_guard_1 = require("../common/guards/session.guard");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const auth_messages_1 = require("./auth.messages");
const auth_service_1 = require("./auth.service");
const client_ip_1 = require("./client-ip");
const login_throttle_service_1 = require("./login-throttle.service");
const password_hasher_1 = require("./password-hasher");
const password_policy_1 = require("./password-policy");
const session_service_1 = require("./session.service");
// Tên loại sự kiện audit của việc tự đổi mật khẩu (SPEC-1/R-19): do người làm đặt; kết quả dùng chung từ vựng với đăng nhập.
exports.PASSWORD_AUDIT = { action: 'password_change' };
let PasswordService = class PasswordService {
    pool;
    accounts;
    hasher;
    sessions;
    audit;
    throttle;
    constructor(pool, accounts, hasher, sessions, audit, throttle) {
        this.pool = pool;
        this.accounts = accounts;
        this.hasher = hasher;
        this.sessions = sessions;
        this.audit = audit;
        this.throttle = throttle;
    }
    // SPEC-1/R-11, R-04, R-10, R-12, R-21; DSN-1/API-04, RZ-11. Verify mật khẩu hiện tại chạy ngoài giao dịch (như đăng nhập); giao dịch lấy khóa tư vấn
    // tài khoản rồi nguồn TRƯỚC khi khóa dòng account (DSN-1/RZ-12), đọc lại khóa tạm, rồi quyết định. Lỗi chỉ ném sau commit.
    async change(accountId, input, sourceIp) {
        const { currentPassword, newPassword } = input;
        const source = (0, client_ip_1.normalizeIp)(sourceIp);
        const sourceKey = source === null ? client_ip_1.UNKNOWN_SOURCE_KEY : (0, client_ip_1.sourceKeyOf)(source);
        const credentials = await this.accounts.findCredentialsById(accountId);
        if (credentials === null)
            throw (0, session_guard_1.unauthorized)();
        const { account } = credentials;
        const key = account.address.slice(0, 512);
        const alreadyLocked = await this.throttle.isLocked(key, sourceKey);
        const correct = await this.hasher.verify(credentials.passwordHash, currentPassword);
        const violations = correct ? (0, password_policy_1.validatePasswordPolicy)(newPassword) : [];
        const unchanged = correct && newPassword === currentPassword;
        // Băm mật khẩu mới trước khi giữ khóa (tốn thời gian), chỉ khi sẽ dùng tới.
        const newHash = correct && !alreadyLocked && violations.length === 0 && !unchanged ? await this.hasher.hash(newPassword) : null;
        const outcome = await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            const turn = await this.throttle.enter(tx, key, sourceKey);
            const entry = (result, action = exports.PASSWORD_AUDIT.action) => ({ actor: account.address, target: account.address, sourceIp: source, action, result });
            if (turn.lockedMinutes !== null) {
                // Đang khóa: 429, không đếm, không gia hạn, không kết thúc phiên.
                await this.audit.append(entry(auth_service_1.LOGIN_AUDIT.lockedOut), tx);
                return { kind: 'locked', lockedMinutes: turn.lockedMinutes };
            }
            // SPEC-1/R-21: mật khẩu vừa xác minh phải còn là mật khẩu hiện tại lúc giữ khóa dòng, nếu không thì coi như sai.
            const locked = correct ? await this.accounts.lockForLogin(tx, account.id) : null;
            const current = correct && locked !== null && locked.passwordVersion === account.passwordVersion;
            if (!current) {
                const locksCreated = await this.throttle.recordFailure(tx, key, sourceKey, turn.now);
                await this.audit.append(entry(auth_service_1.LOGIN_AUDIT.failure), tx);
                for (const scope of locksCreated) {
                    await this.audit.append({ ...entry(auth_service_1.LOGIN_AUDIT.locked, auth_service_1.LOGIN_AUDIT.lockAction), target: scope === 'account' ? account.address : sourceKey }, tx);
                }
                return { kind: 'wrong', locksCreated };
            }
            if (violations.length > 0)
                return { kind: 'policy', violations };
            if (unchanged)
                return { kind: 'unchanged' };
            // SPEC-1/R-10, R-18: chỉ đổi mật khẩu, rồi kết thúc mọi phiên (kể cả phiên hiện tại) trong cùng giao dịch, một bản ghi audit.
            // Hiếm: khóa hết hạn giữa lần kiểm nhanh và giao dịch nên chưa băm; băm tại chỗ thay vì ghi null.
            await this.accounts.setPassword(tx, account.id, newHash ?? (await this.hasher.hash(newPassword)), false);
            await this.sessions.endAll(tx, account.id);
            await this.audit.append(entry(auth_service_1.LOGIN_AUDIT.success), tx);
            return { kind: 'changed' };
        });
        if (outcome.kind === 'locked')
            throw (0, auth_messages_1.tooManyAttempts)(outcome.lockedMinutes);
        if (outcome.kind === 'wrong') {
            for (const scope of outcome.locksCreated)
                this.throttle.logLocked(scope);
            throw (0, auth_messages_1.currentPasswordIncorrect)();
        }
        if (outcome.kind === 'policy')
            throw (0, auth_messages_1.passwordPolicyViolated)(outcome.violations);
        if (outcome.kind === 'unchanged')
            throw (0, auth_messages_1.passwordUnchanged)();
    }
};
exports.PasswordService = PasswordService;
exports.PasswordService = PasswordService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function, account_repository_1.AccountRepository,
        password_hasher_1.PasswordHasher,
        session_service_1.SessionService,
        audit_service_1.AuditService,
        login_throttle_service_1.LoginThrottleService])
], PasswordService);
