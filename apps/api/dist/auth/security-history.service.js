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
exports.SecurityHistoryService = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// DSN-1/DM-14, SPEC-1/R-15: chỉ đọc. Không có hàm sửa hay xóa; trigger của DB cũng chặn UPDATE, DELETE và TRUNCATE.
let SecurityHistoryService = class SecurityHistoryService {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // DSN-1/API-05: chỉ lọc theo account_id của phiên, mới nhất trước.
    async list(accountId, limit, offset) {
        const { rows } = await this.pool.query(`SELECT kind, actor, at, host(source_ip) AS ip FROM security_history
        WHERE account_id = $1 ORDER BY at DESC, id DESC LIMIT $2 OFFSET $3`, [accountId, limit, offset]);
        return rows.map((row) => ({ kind: row.kind, actor: row.actor, at: row.at.toISOString(), sourceIp: row.ip }));
    }
};
exports.SecurityHistoryService = SecurityHistoryService;
exports.SecurityHistoryService = SecurityHistoryService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], SecurityHistoryService);
