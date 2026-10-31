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
exports.LoginThrottleRepository = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
// DSN-1/DM-11: ba bảng không có khóa ngoại, khóa là chuỗi địa chỉ đã chuẩn hóa (kể cả địa chỉ không tồn tại) hay khóa nguồn (IPv4 hoặc
// /64 của IPv6). Mọi mốc thời gian do người gọi truyền (đồng hồ của app đọc sau khi giữ khóa), không dùng now() của DB: thứ tự mốc bằng
// thứ tự lấy khóa (DSN-1/RZ-12).
let LoginThrottleRepository = class LoginThrottleRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // Khóa tư vấn theo giao dịch: tuần tự hóa mọi lượt của cùng một khóa, có tác dụng cả khi chưa có dòng login_lock.
    async lock(tx, scope, key) {
        await (0, transaction_1.advisoryXactLock)(tx, `login:${scope}:${key}`);
    }
    async findLock(tx, scope, key) {
        const { rows } = await tx.query('SELECT locked_at, locked_until FROM login_lock WHERE scope = $1 AND key = $2', [
            scope,
            key,
        ]);
        return rows[0] ? { lockedAt: rows[0].locked_at, lockedUntil: rows[0].locked_until } : null;
    }
    // Kiểm nhanh ngoài giao dịch (không khóa): để request tới khóa đang bị khóa không tốn thêm việc nào so với request khác; quyết định cuối
    // vẫn do enter() đọc lại dưới khóa tư vấn.
    async isLocked(scope, key, now) {
        const { rowCount } = await this.pool.query('SELECT 1 FROM login_lock WHERE scope = $1 AND key = $2 AND locked_until > $3', [scope, key, now]);
        return rowCount === 1;
    }
    // `accountKey` null: địa chỉ hoặc mật khẩu rỗng, chỉ được đếm theo nguồn.
    // SPEC-1/R-12, DSN-1/RZ-14: gỡ khóa theo tài khoản (admin đặt mật khẩu tạm). Chỉ xóa dòng login_lock: không đụng login_failure và login_account_reset.
    async deleteAccountLock(tx, accountKey) {
        await tx.query("DELETE FROM login_lock WHERE scope = 'account' AND key = $1", [accountKey]);
    }
    async insertFailure(tx, accountKey, sourceKey, at) {
        await tx.query('INSERT INTO login_failure (account_key, source_key, at) VALUES ($1, $2, $3)', [accountKey, sourceKey, at]);
    }
    // Đếm lần thất bại của tài khoản sau lần đặt lại gần nhất và trong cửa sổ trượt tính ngược từ `at`; lần cách đúng một cửa sổ bị loại (at > ...).
    async countAccountFailures(tx, accountKey, at, windowSeconds) {
        const { rows } = await tx.query(`SELECT count(*)::int AS n FROM login_failure
        WHERE account_key = $1
          AND at > greatest(
            $2::timestamptz - make_interval(secs => $3::double precision),
            COALESCE((SELECT reset_at FROM login_account_reset WHERE account_key = $1), '-infinity'::timestamptz)
          )`, [accountKey, at, windowSeconds]);
        return rows[0].n;
    }
    // Bộ đếm theo nguồn đếm mọi dòng của source_key trong cửa sổ, không đọc login_account_reset: đăng nhập thành công không làm nó giảm.
    async countSourceFailures(tx, sourceKey, at, windowSeconds) {
        const { rows } = await tx.query('SELECT count(*)::int AS n FROM login_failure WHERE source_key = $1 AND at > $2::timestamptz - make_interval(secs => $3::double precision)', [sourceKey, at, windowSeconds]);
        return rows[0].n;
    }
    async upsertLock(tx, scope, key, lockedAt, lockedUntil) {
        await tx.query(`INSERT INTO login_lock (scope, key, locked_at, locked_until) VALUES ($1, $2, $3, $4)
       ON CONFLICT (scope, key) DO UPDATE SET locked_at = EXCLUDED.locked_at, locked_until = EXCLUDED.locked_until`, [scope, key, lockedAt, lockedUntil]);
    }
    // Đăng nhập thành công chỉ ghi mốc đặt lại; không xóa hay sửa dòng login_failure nào để bộ đếm theo nguồn không giảm.
    async upsertReset(tx, accountKey, resetAt) {
        await tx.query(`INSERT INTO login_account_reset (account_key, reset_at) VALUES ($1, $2)
       ON CONFLICT (account_key) DO UPDATE SET reset_at = EXCLUDED.reset_at`, [accountKey, resetAt]);
    }
};
exports.LoginThrottleRepository = LoginThrottleRepository;
exports.LoginThrottleRepository = LoginThrottleRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], LoginThrottleRepository);
