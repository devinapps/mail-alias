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
exports.ReadyService = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
const provisioning_step_repository_1 = require("./provisioning-step.repository");
const step_executor_1 = require("./step-executor");
const probe_inbound_step_1 = require("./steps/probe-inbound.step");
const probe_outbound_step_1 = require("./steps/probe-outbound.step");
// SPEC-2/R-07, DSN-1/RZ-28: chạy hai thư thử; chỉ khi cả hai done mới UPDATE state (X-01, X-17, X-21).
let ReadyService = class ReadyService {
    pool;
    executor;
    constructor(pool, steps, inbound, outbound) {
        this.pool = pool;
        // StepExecutor sắp theo STEP_ORDER không có probe_*: hai bước cùng chỉ số, sắp ổn định nên giữ thứ tự inbound rồi outbound.
        this.executor = new step_executor_1.StepExecutor(steps, [inbound, outbound]);
    }
    async check(input) {
        const run = await this.executor.run(input);
        if (run.failedStep !== undefined) {
            // SPEC-2/X-10: chưa ready thì giữ setup incomplete, nêu tên bước lỗi.
            return { ready: false, state: await this.stateOf(input.accountId), failedStep: run.failedStep, ...(run.failure === undefined ? {} : { failure: run.failure }) };
        }
        // SPEC-2/X-01: enabled; SPEC-2/X-17 (migrated_disabled) và SPEC-2/X-21 (disabled_before_move): disabled. Chỉ đi từ setup_incomplete.
        const { rows } = await this.pool.query(`UPDATE account
          SET state = CASE WHEN migrated_disabled OR disabled_before_move THEN 'disabled'::account_state ELSE 'enabled'::account_state END
        WHERE id = $1 AND state = 'setup_incomplete'
        RETURNING state`, [input.accountId]);
        return { ready: true, state: rows[0]?.state ?? (await this.stateOf(input.accountId)) };
    }
    async stateOf(accountId) {
        const { rows } = await this.pool.query('SELECT state FROM account WHERE id = $1', [accountId]);
        return rows[0]?.state ?? 'setup_incomplete';
    }
};
exports.ReadyService = ReadyService;
exports.ReadyService = ReadyService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(provisioning_step_repository_1.ProvisioningStepRepository)),
    __param(2, (0, common_1.Inject)(probe_inbound_step_1.ProbeInboundStep)),
    __param(3, (0, common_1.Inject)(probe_outbound_step_1.ProbeOutboundStep)),
    __metadata("design:paramtypes", [Function, provisioning_step_repository_1.ProvisioningStepRepository,
        probe_inbound_step_1.ProbeInboundStep,
        probe_outbound_step_1.ProbeOutboundStep])
], ReadyService);
