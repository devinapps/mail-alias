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
exports.ProvisioningStepRepository = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
let ProvisioningStepRepository = class ProvisioningStepRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async accountExists(accountId) {
        const { rows } = await this.pool.query('SELECT 1 FROM account WHERE id = $1', [accountId]);
        return rows.length > 0;
    }
    // Theo thứ tự enum (group, send_as, calendar, drive_folder, probe_*).
    async list(accountId) {
        const { rows } = await this.pool.query('SELECT step, status, first_call_at, finished_at, error_text FROM provisioning_step WHERE account_id = $1 ORDER BY step', [accountId]);
        return rows;
    }
    // Bắt đầu (hay chạy lại) một bước chưa done: giữ first_call_at đã lưu (mốc 10 phút của SPEC-2/R-06), chưa có thì đặt `nowMs`.
    // Trả mốc (ms). Bước đã done không bị đổi.
    async begin(accountId, step, nowMs) {
        const { rows } = await this.pool.query(`INSERT INTO provisioning_step (account_id, step, status, first_call_at)
       VALUES ($1, $2, 'pending', $3)
       ON CONFLICT (account_id, step) DO UPDATE
         SET status = CASE WHEN provisioning_step.status = 'done' THEN provisioning_step.status ELSE 'pending' END,
             first_call_at = COALESCE(provisioning_step.first_call_at, EXCLUDED.first_call_at)
       RETURNING first_call_at`, [accountId, step, new Date(nowMs)]);
        return rows[0].first_call_at.getTime();
    }
    async finish(accountId, step, outcome, nowMs) {
        await this.pool.query(`UPDATE provisioning_step SET status = $3, finished_at = $4, error_text = $5 WHERE account_id = $1 AND step = $2`, [accountId, step, outcome.status, new Date(nowMs), outcome.status === 'failed' ? outcome.error : (outcome.note ?? null)]);
    }
};
exports.ProvisioningStepRepository = ProvisioningStepRepository;
exports.ProvisioningStepRepository = ProvisioningStepRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], ProvisioningStepRepository);
