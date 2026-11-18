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
exports.AccountListRepository = exports.ACCOUNT_LIST_PAGE_SIZE = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
exports.ACCOUNT_LIST_PAGE_SIZE = 50;
// `%` và `_` của người dùng là chữ thường, không phải ký tự đại diện của LIKE.
const likePattern = (filter) => `%${filter.replace(/[\\%_]/g, '\\$&')}%`;
let AccountListRepository = class AccountListRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // SPEC-2/R-01, DSN-1/RZ-22: LEFT JOIN hub (alias đã lên admin vẫn có hub_id nên vẫn hiện hub), COUNT(*) OVER() làm total trong cùng truy vấn.
    // Cột liệt kê trắng: không bao giờ SELECT password_hash hay `*`.
    async list(page, filter) {
        const { rows } = await this.pool.query(`SELECT a.id, a.address, a.display_name, a.role, a.state, a.hub_id, h.address AS hub_address, COUNT(*) OVER() AS total
       FROM account a LEFT JOIN hub h ON h.id = a.hub_id
       WHERE $1::text IS NULL OR a.address ILIKE $1 OR a.display_name ILIKE $1
       ORDER BY a.address, a.id
       LIMIT $2 OFFSET $3`, [filter === undefined || filter === '' ? null : likePattern(filter), exports.ACCOUNT_LIST_PAGE_SIZE, (page - 1) * exports.ACCOUNT_LIST_PAGE_SIZE]);
        return {
            items: rows.map((row) => ({
                id: row.id,
                address: row.address,
                display_name: row.display_name,
                hub: row.hub_id === null || row.hub_address === null ? null : { id: row.hub_id, address: row.hub_address },
                role: row.role,
                state: row.state,
            })),
            total: rows[0] ? Number(rows[0].total) : 0,
        };
    }
};
exports.AccountListRepository = AccountListRepository;
exports.AccountListRepository = AccountListRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], AccountListRepository);
