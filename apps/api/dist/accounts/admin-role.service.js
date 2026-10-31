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
exports.AdminRoleService = exports.ROLE_AUDIT = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("../audit/audit.service");
const client_ip_1 = require("../auth/client-ip");
const session_service_1 = require("../auth/session.service");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const account_repository_1 = require("./account.repository");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Tên loại sự kiện audit của việc đổi vai trò (SPEC-1/R-19): do người làm đặt.
exports.ROLE_AUDIT = { action: 'role_change', granted: 'granted', revoked: 'revoked' };
const notFound = () => new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
const forbidden = () => new error_codes_1.AppError(error_codes_1.ErrorCode.FORBIDDEN, 403);
const conflict = (code, details) => new error_codes_1.AppError(code, 409, details);
let AdminRoleService = class AdminRoleService {
    pool;
    accounts;
    sessions;
    audit;
    constructor(pool, accounts, sessions, audit) {
        this.pool = pool;
        this.accounts = accounts;
        this.sessions = sessions;
        this.audit = audit;
    }
    // DSN-1/API-09, RZ-17: cấp. Thứ tự của bảng quyết định SPEC-1/R-17: không tồn tại 404, chính mình 403, không đổi gì 200, alias đang dùng chưa xác nhận 409.
    grant(actorId, targetId, confirmed, sourceIp) {
        return this.change('admin', actorId, targetId, confirmed === true, sourceIp);
    }
    // DSN-1/API-10, RZ-17: thu hồi; thêm hai từ chối 409: admin cuối cùng, login chỉ admin (không hub).
    revoke(actorId, targetId, sourceIp) {
        return this.change('alias', actorId, targetId, false, sourceIp);
    }
    async change(to, actorId, targetId, confirmed, sourceIp) {
        if (!UUID.test(targetId))
            throw notFound();
        const source = (0, client_ip_1.normalizeIp)(sourceIp);
        return (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            // Khóa theo một thứ tự cố định để không deadlock: với thu hồi, mọi dòng admin theo id (hai admin thu hồi chéo cùng lúc được tuần tự hóa
            // và người đến sau thấy vai trò đã đổi), rồi dòng đích nếu đích không phải admin; với cấp, chỉ dòng đích.
            const admins = to === 'alias' ? await this.lockAdmins(tx) : [];
            const target = admins.find((row) => row.id === targetId) ?? (await this.lockRow(tx, targetId));
            if (target === null)
                throw notFound();
            // Người gọi phải còn là admin lúc giữ khóa (có thể vừa bị thu hồi bởi request song song).
            const actor = admins.find((row) => row.id === actorId) ?? (await this.rowOf(tx, actorId));
            if (actor === null || actor.role !== 'admin')
                throw forbidden();
            if (target.id === actorId)
                throw forbidden();
            if (to === 'alias') {
                // Chỉ đạt tới được khi người gọi vẫn nằm trong `admins` (đã qua kiểm 403 ở trên), nên với đích là admin khác thì luôn có từ hai admin; giữ theo RZ-17 làm lưới an toàn.
                if (target.role === 'admin' && admins.length === 1)
                    throw conflict('LAST_ADMIN');
                if (target.role === 'admin' && target.hub_id === null)
                    throw conflict('ADMIN_ONLY_LOGIN');
            }
            if (target.role === to)
                return { changed: false };
            if (to === 'admin' && target.hub_id !== null && !confirmed)
                throw conflict('CONFIRMATION_REQUIRED', { confirmationRequired: true });
            // SPEC-1/R-10, R-18: chỉ đổi role, rồi kết thúc mọi phiên của đích, một bản ghi audit, cùng giao dịch.
            await this.accounts.setRole(tx, target.id, to);
            await this.sessions.endAll(tx, target.id);
            await this.audit.append({ actor: actor.address, target: target.address, sourceIp: source, action: exports.ROLE_AUDIT.action, result: to === 'admin' ? exports.ROLE_AUDIT.granted : exports.ROLE_AUDIT.revoked }, tx);
            return { changed: true };
        });
    }
    async lockAdmins(tx) {
        const { rows } = await tx.query("SELECT id, address, role, hub_id FROM account WHERE role = 'admin' ORDER BY id FOR UPDATE");
        return rows;
    }
    async lockRow(tx, id) {
        const { rows } = await tx.query('SELECT id, address, role, hub_id FROM account WHERE id = $1 FOR UPDATE', [id]);
        return rows[0] ?? null;
    }
    async rowOf(tx, id) {
        const { rows } = await tx.query('SELECT id, address, role, hub_id FROM account WHERE id = $1', [id]);
        return rows[0] ?? null;
    }
};
exports.AdminRoleService = AdminRoleService;
exports.AdminRoleService = AdminRoleService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function, account_repository_1.AccountRepository,
        session_service_1.SessionService,
        audit_service_1.AuditService])
], AdminRoleService);
