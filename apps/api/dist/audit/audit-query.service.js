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
exports.AuditQueryService = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../common/config/config.module");
const db_module_1 = require("../db/db.module");
// DSN-1/API-11, SPEC-1/R-19: chỉ đọc; role DB của api chỉ có SELECT và INSERT trên audit_entry (migration 0004).
let AuditQueryService = class AuditQueryService {
    pool;
    config;
    constructor(pool, config) {
        this.pool = pool;
        this.config = config;
    }
    async list({ account, from, to, limit, offset }) {
        // Ngày theo múi giờ công ty: [00:00 của from, 00:00 của ngày sau to) tính trong múi giờ đó rồi đổi sang thời điểm tuyệt đối (đúng cả ngày có DST).
        const { rows } = await this.pool.query(`SELECT actor, target, at, host(source_ip) AS ip, action, result FROM audit_entry
        WHERE ($1::text IS NULL OR actor = $1 OR target = $1)
          AND ($2::date IS NULL OR at >= ($2::date)::timestamp AT TIME ZONE $4)
          AND ($3::date IS NULL OR at < (($3::date + 1))::timestamp AT TIME ZONE $4)
        ORDER BY at DESC, id DESC LIMIT $5 OFFSET $6`, [account ?? null, from ?? null, to ?? null, this.config.company.timezone, limit, offset]);
        return rows.map((row) => ({ actor: row.actor, target: row.target, at: row.at.toISOString(), sourceIp: row.ip, action: row.action, result: row.result }));
    }
};
exports.AuditQueryService = AuditQueryService;
exports.AuditQueryService = AuditQueryService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(config_module_1.CONFIG)),
    __metadata("design:paramtypes", [Function, Object])
], AuditQueryService);
