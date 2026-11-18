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
exports.DailyJobsModule = void 0;
const common_1 = require("@nestjs/common");
const alert_sender_1 = require("../alerts/alert-sender");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const health_module_1 = require("../health/health.module");
const reconciliation_controller_1 = require("../provisioning/reconciliation.controller");
const delegation_health_job_1 = require("./delegation-health.job");
const job_registry_1 = require("./job-registry");
const jobs_module_1 = require("./jobs.module");
const reconciliation_job_1 = require("./reconciliation.job");
const slot_reservation_sweep_job_1 = require("./slot-reservation-sweep.job");
// DSN-1/CMP-13, PLAN-3/TK-53: đăng ký ba job của PLAN-3 vào JobRegistry của worker khi khởi tạo (trước JobScheduler.start): quét chỗ giữ mồ côi mỗi 10 phút
// (RZ-25), đối soát và health check delegation lúc 02:00 giờ công ty, hai job sau chạy bù lúc khởi động (SPEC-2/AC-110). Google do module toàn cục của
// WorkerModule cấp; AlertSender do AlertIncidentModule (toàn cục) cấp và có thể là undefined (chỉ ghi log).
let DailyJobsModule = class DailyJobsModule {
    registry;
    sweep;
    reconciliation;
    delegationHealth;
    constructor(registry, sweep, reconciliation, delegationHealth) {
        this.registry = registry;
        this.sweep = sweep;
        this.reconciliation = reconciliation;
        this.delegationHealth = delegationHealth;
    }
    onModuleInit() {
        this.registry.register(this.sweep);
        this.registry.register(this.reconciliation);
        this.registry.register(this.delegationHealth);
    }
};
exports.DailyJobsModule = DailyJobsModule;
exports.DailyJobsModule = DailyJobsModule = __decorate([
    (0, common_1.Module)({
        imports: [db_module_1.DbModule, jobs_module_1.JobsModule, reconciliation_controller_1.ReconciliationModule, health_module_1.DelegationHealthModule],
        providers: [
            reconciliation_job_1.ReconciliationJob,
            delegation_health_job_1.DelegationHealthJob,
            {
                provide: slot_reservation_sweep_job_1.SlotReservationSweepJob,
                inject: [db_module_1.PG_POOL, { token: alert_sender_1.AlertSender, optional: true }],
                useFactory: (pool, sender) => new slot_reservation_sweep_job_1.SlotReservationSweepJob(pool, (0, logger_1.createLogger)().child({ component: 'slot-reservation-sweep' }), sender),
            },
        ],
    }),
    __param(0, (0, common_1.Inject)(job_registry_1.JobRegistry)),
    __param(1, (0, common_1.Inject)(slot_reservation_sweep_job_1.SlotReservationSweepJob)),
    __param(2, (0, common_1.Inject)(reconciliation_job_1.ReconciliationJob)),
    __param(3, (0, common_1.Inject)(delegation_health_job_1.DelegationHealthJob)),
    __metadata("design:paramtypes", [job_registry_1.JobRegistry,
        slot_reservation_sweep_job_1.SlotReservationSweepJob,
        reconciliation_job_1.ReconciliationJob,
        delegation_health_job_1.DelegationHealthJob])
], DailyJobsModule);
