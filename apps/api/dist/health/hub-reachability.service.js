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
exports.HubReachabilityService = void 0;
const common_1 = require("@nestjs/common");
const alert_incident_service_1 = require("../alerts/alert-incident.service");
const session_service_1 = require("../auth/session.service");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const hub_reachability_repository_1 = require("./hub-reachability.repository");
// Số lượt liên tiếp lỗi Gmail thì hub mang dấu (SPEC-1/T-07).
const GMAIL_FAILS_TO_MARK = 2;
// SPEC-1/T-07, SPEC-1/R-08, DSN-1/RZ-08: đặt hay gỡ hub.unreachable_since sau mỗi lượt kiểm hub. Lượt đạt = mạo danh và Gmail cùng đạt.
// Khóa dòng hub nên hai lượt đến cùng lúc được tuần tự hóa và chuỗi đếm không mất lần cập nhật.
let HubReachabilityService = class HubReachabilityService {
    pool;
    clock;
    repository;
    alerts;
    constructor(pool, clock, repository, alerts) {
        this.pool = pool;
        this.clock = clock;
        this.repository = repository;
        this.alerts = alerts;
    }
    async applyCheck(input) {
        const now = this.clock.now();
        const outcome = await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
            const hub = await this.repository.lock(tx, input.hubId);
            if (hub === null)
                return { kind: 'missing' };
            const passed = input.hubExists && input.impersonation && input.gmail;
            const streak = input.gmail ? 0 : hub.gmailFailStreak + 1;
            const hardFailure = !input.hubExists || !input.impersonation;
            if (passed) {
                await this.repository.save(tx, input.hubId, null, 0);
                return { kind: 'applied', marked: false, cleared: hub.unreachableSince !== null };
            }
            const mark = hardFailure || streak >= GMAIL_FAILS_TO_MARK;
            // Hub đã mang dấu giữ mốc đặt đầu tiên.
            const since = mark ? (hub.unreachableSince ?? now) : hub.unreachableSince;
            await this.repository.save(tx, input.hubId, since, streak);
            return { kind: 'applied', marked: mark && hub.unreachableSince === null, cleared: false };
        });
        // Sau khi giao dịch đã commit: cảnh báo chỉ nhìn thấy trạng thái đã ghi, và lỗi gửi không làm hỏng việc đặt dấu.
        if (outcome.kind === 'applied') {
            if (outcome.marked)
                this.alerts.notifyHubUnreachable(input.hubId);
            if (outcome.cleared)
                this.alerts.resolveHubUnreachable(input.hubId);
        }
        return outcome;
    }
};
exports.HubReachabilityService = HubReachabilityService;
exports.HubReachabilityService = HubReachabilityService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __metadata("design:paramtypes", [Function, Object, hub_reachability_repository_1.HubReachabilityRepository,
        alert_incident_service_1.AlertIncidentService])
], HubReachabilityService);
