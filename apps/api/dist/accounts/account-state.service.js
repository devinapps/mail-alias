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
exports.AccountStateService = exports.ACCOUNT_NOT_DISABLED = exports.ACCOUNT_NOT_ENABLED = void 0;
const common_1 = require("@nestjs/common");
const session_repository_1 = require("../auth/session.repository");
const error_codes_1 = require("../common/errors/error-codes");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const admin_guard_lock_1 = require("./admin-guard-lock");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Mã 409 của hai từ chối theo trạng thái (DSN-1/API-35, API-36): do người làm đặt.
exports.ACCOUNT_NOT_ENABLED = 'ACCOUNT_NOT_ENABLED';
exports.ACCOUNT_NOT_DISABLED = 'ACCOUNT_NOT_DISABLED';
// Tắt và bật lại login (SPEC-2/R-10, DSN-1/RZ-31). Chỉ đổi cơ sở dữ liệu của app: không gọi Google, mail tới địa chỉ vẫn được nhận và giữ ở hub.
// Tự tắt và admin enabled cuối (PLAN-3/TK-20) dùng cùng khóa FOR UPDATE NOWAIT như DSN-1/RZ-29 (admin-guard-lock).
let AccountStateService = class AccountStateService {
    pool;
    sessions;
    constructor(pool, sessions) {
        this.pool = pool;
        this.sessions = sessions;
    }
    // DSN-1/API-35: chỉ từ enabled; phiên bị xóa trong cùng giao dịch với UPDATE (DSN-1/RZ-10) nên không có lúc tài khoản disabled mà phiên còn sống.
    // `actorId` là admin gọi (session.accountId).
    async disable(id, actorId) {
        // SPEC-2/R-10: admin không được tự tắt login của mình.
        if (actorId.toLowerCase() === id.toLowerCase())
            throw new error_codes_1.AppError(admin_guard_lock_1.CANNOT_DISABLE_SELF, 409);
        return this.change(id, 'enabled', 'disabled', exports.ACCOUNT_NOT_ENABLED, async (tx) => {
            // SPEC-2/R-10, DSN-1/RZ-31: khóa NOWAIT và đếm admin enabled khác trong cùng giao dịch với UPDATE.
            await (0, admin_guard_lock_1.assertAnotherAdminEnabled)(tx, id);
            // SPEC-2/R-10: tắt giữ nguyên hai cờ migrated_disabled và disabled_before_move.
            const { rowCount } = await tx.query("UPDATE account SET state = 'disabled' WHERE id = $1 AND state = 'enabled'", [id]);
            if (rowCount === 1)
                await this.sessions.revokeAll(id, tx);
            return rowCount === 1;
        });
    }
    // DSN-1/API-36: chỉ từ disabled; bật lại xóa hai cờ migrated_disabled và disabled_before_move (SPEC-2/DF-10, DF-11).
    enable(id) {
        return this.change(id, 'disabled', 'enabled', exports.ACCOUNT_NOT_DISABLED, async (tx) => {
            const { rowCount } = await tx.query("UPDATE account SET state = 'enabled', migrated_disabled = false, disabled_before_move = false WHERE id = $1 AND state = 'disabled'", [id]);
            return rowCount === 1;
        });
    }
    // Không đổi được thì phân biệt không tồn tại (404, kể cả id sai dạng) với sai trạng thái (409, không đổi gì).
    async change(id, from, to, conflict, apply) {
        if (!UUID.test(id))
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
        return (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            if (await apply(tx))
                return { state: to };
            const { rowCount } = await tx.query('SELECT 1 FROM account WHERE id = $1', [id]);
            throw rowCount === 1 ? new error_codes_1.AppError(conflict, 409, { expectedState: from }) : new error_codes_1.AppError(error_codes_1.ErrorCode.NOT_FOUND, 404);
        });
    }
};
exports.AccountStateService = AccountStateService;
exports.AccountStateService = AccountStateService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function, session_repository_1.SessionRepository])
], AccountStateService);
