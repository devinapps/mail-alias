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
exports.SessionRepository = void 0;
const common_1 = require("@nestjs/common");
const hub_usability_1 = require("../accounts/hub-usability");
const db_module_1 = require("../db/db.module");
// DSN-1/DM-08..DM-10: bảng session chỉ giữ SHA-256 của token. Mốc thời gian do người gọi truyền (đồng hồ tiêm được), không phải now() của DB.
let SessionRepository = class SessionRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // Truyền `tx` để phiên được mở trong giao dịch đã khóa dòng tài khoản (DSN-1/RZ-21).
    async insert(tokenHash, accountId, createdAt, expiresAt, tx) {
        const runner = tx ?? this.pool;
        await runner.query('INSERT INTO session (token_hash, account_id, created_at, expires_at) VALUES ($1, $2, $3, $4)', [
            tokenHash,
            accountId,
            createdAt,
            expiresAt,
        ]);
    }
    // SPEC-1/R-05: còn hạn khi now < expires_at (tuổi đúng TTL là hết hạn). Vai trò đọc từ account.role ở mỗi lần (SPEC-1/R-16); hub dùng được hay không
    // tính từ account.hub_id và hub.state, hub.unreachable_since ở mỗi lần (DSN-1/RZ-08, API-18).
    async findLive(tokenHash, now) {
        const { rows } = await this.pool.query(`SELECT s.account_id, a.role, a.address, a.must_change_password AS must_change, a.hub_id, h.state AS hub_state, h.unreachable_since
         FROM session s JOIN account a ON a.id = s.account_id LEFT JOIN hub h ON h.id = a.hub_id
        WHERE s.token_hash = $1 AND $2 < s.expires_at`, [tokenHash, now]);
        const row = rows[0];
        if (!row)
            return null;
        const hub = row.hub_state === null ? null : { state: row.hub_state, unreachableSince: row.unreachable_since };
        return {
            accountId: row.account_id,
            role: row.role,
            address: row.address,
            mustChangePassword: row.must_change,
            hubId: row.hub_id,
            hub: (0, hub_usability_1.hubUsability)({ role: row.role, hubId: row.hub_id }, hub),
        };
    }
    // SPEC-1/R-10: kết thúc mọi phiên của một tài khoản, trong giao dịch đổi thuộc tính của nó.
    async revokeAll(accountId, tx) {
        await tx.query('DELETE FROM session WHERE account_id = $1', [accountId]);
    }
    // SPEC-1/R-10: retire hub kết thúc phiên của mọi alias đang ở hub đó.
    async revokeAllForHub(hubId, tx) {
        await tx.query('DELETE FROM session WHERE account_id IN (SELECT id FROM account WHERE hub_id = $1)', [hubId]);
    }
    // DSN-1/RZ-09: thu hồi đúng phiên của băm này (kể cả đã hết hạn); trả địa chỉ của tài khoản nếu có dòng bị xóa, null nếu không.
    async revoke(tokenHash, tx) {
        const { rows } = await tx.query(`WITH deleted AS (DELETE FROM session WHERE token_hash = $1 RETURNING account_id)
       SELECT a.address FROM deleted d JOIN account a ON a.id = d.account_id`, [tokenHash]);
        return rows[0]?.address ?? null;
    }
    // Trả số phiên đã xóa.
    async deleteExpired(now) {
        const result = await this.pool.query('DELETE FROM session WHERE expires_at <= $1', [now]);
        return result.rowCount ?? 0;
    }
};
exports.SessionRepository = SessionRepository;
exports.SessionRepository = SessionRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], SessionRepository);
