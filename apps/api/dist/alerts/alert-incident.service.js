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
exports.AlertIncidentService = void 0;
const common_1 = require("@nestjs/common");
const session_service_1 = require("../auth/session.service");
const alert_incident_repository_1 = require("./alert-incident.repository");
const alert_sender_1 = require("./alert-sender");
const logger_1 = require("../common/logging/logger");
const NO_HUB_CHECK = 'no_hub';
const HUB_UNREACHABLE_CHECK = 'unreachable';
// SPEC-1/R-08 (a): tối đa một email mỗi giờ cho mỗi alias, mốc neo vào lần gửi trước (DSN-1/RZ-08).
const ACCOUNT_REMINDER_SECONDS = 3600;
// Chống lặp trong tiến trình: một cookie còn sống của alias mất hub không được bơm hai truy vấn ghi cho mỗi request. Cùng khóa trong khoảng này thì bỏ qua
// (đã được xử lý hoặc sẽ được xử lý bởi lượt trước); đồng hồ app, nên test đổi giờ vẫn thấy.
const DEDUPE_MS = 60_000;
const DEDUPE_MAX_ENTRIES = 10_000;
// DSN-1/CMP-10, DSN-1/RZ-08, SPEC-1/R-08: cảnh báo khi alias không có hub dùng được. Gửi SAU khi đã trả phản hồi (setImmediate), không bao giờ làm hỏng
// request: lỗi chỉ ghi log. Nhắc mỗi giờ và đóng sự cố hub theo SPEC-4/R-11 là việc của PLAN của SPEC-4, mở rộng cùng service này.
let AlertIncidentService = class AlertIncidentService {
    repository;
    clock;
    sender;
    pending = new Set();
    recent = new Map();
    // Các việc cùng khóa chạy nối đuôi nhau: mở rồi đóng sự cố của một hub không được đảo thứ tự (đóng chạy trước mở thì sự cố mồ côi).
    tails = new Map();
    logger = (0, logger_1.createLogger)().child({ component: 'alert-incident' });
    constructor(repository, clock, sender) {
        this.repository = repository;
        this.clock = clock;
        this.sender = sender;
    }
    // (a) Alias không có hub: cảnh báo toàn vẹn dữ liệu nêu tên alias, tối đa một thư mỗi giờ cho mỗi alias.
    notifyNoHub(account) {
        if (this.seenRecently(`account:${account.id}`))
            return;
        this.schedule(`account:${account.id}`, async () => {
            const now = this.clock.now();
            const send = (await this.repository.open('account', account.id, NO_HUB_CHECK, now)) ||
                (await this.repository.claimRenotify('account', account.id, NO_HUB_CHECK, now, ACCOUNT_REMINDER_SECONDS));
            if (send) {
                await this.deliver({
                    subject: `Cảnh báo toàn vẹn dữ liệu: alias ${account.address} không có hub dùng được`,
                    text: `Alias ${account.address} đăng nhập hoặc gửi request nhưng không có hub dùng được (chưa gán, hub bị tắt hay bị gỡ). Cần admin kiểm tra.`,
                });
            }
        });
    }
    // (b) Hub mang dấu không truy cập được: cảnh báo theo sự cố của hub, mở một lần cho mỗi hub, không nêu tên alias.
    notifyHubUnreachable(hubId) {
        if (this.seenRecently(`hub:${hubId}`))
            return;
        this.schedule(`hub:${hubId}`, async () => {
            if (!(await this.repository.open('hub', hubId, HUB_UNREACHABLE_CHECK, this.clock.now())))
                return;
            const address = (await this.repository.hubAddress(hubId)) ?? hubId;
            await this.deliver({
                subject: `Sự cố hub ${address}: hộp thư không truy cập được`,
                text: `Hub ${address} đang mang dấu không truy cập được; người dùng của hub nhận thông báo tạm thời không truy cập được.`,
            });
        });
    }
    // Hub hết mang dấu: đóng sự cố hub (DSN-1/RZ-08). Bỏ khóa chống lặp để lần đặt dấu kế tiếp, dù ngay sau đó, mở sự cố mới.
    resolveHubUnreachable(hubId) {
        this.recent.delete(`hub:${hubId}`);
        this.schedule(`hub:${hubId}`, () => this.repository.resolve('hub', hubId, HUB_UNREACHABLE_CHECK, this.clock.now()));
    }
    // Chờ mọi cảnh báo đang chờ gửi xong (dùng trong test).
    async settled() {
        while (this.pending.size > 0)
            await Promise.allSettled([...this.pending]);
    }
    async deliver(content) {
        if (!this.sender) {
            this.logger.warn('Chưa cấu hình bộ gửi cảnh báo (AlertSender): sự cố đã ghi, chưa gửi thư');
            return;
        }
        await this.sender.send(content);
    }
    seenRecently(key) {
        const now = this.clock.now().getTime();
        const last = this.recent.get(key);
        if (last !== undefined && now - last >= 0 && now - last < DEDUPE_MS)
            return true;
        if (this.recent.size >= DEDUPE_MAX_ENTRIES) {
            for (const [entry, at] of this.recent)
                if (Math.abs(now - at) >= DEDUPE_MS)
                    this.recent.delete(entry);
            if (this.recent.size >= DEDUPE_MAX_ENTRIES)
                this.recent.clear();
        }
        this.recent.set(key, now);
        return false;
    }
    schedule(key, task) {
        const previous = this.tails.get(key) ?? Promise.resolve();
        const job = previous
            .then(() => new Promise((resolve) => setImmediate(resolve)))
            .then(task)
            .catch((error) => this.logger.error({ err: error }, 'Không xử lý được cảnh báo sự cố'))
            .finally(() => {
            this.pending.delete(job);
            if (this.tails.get(key) === job)
                this.tails.delete(key);
        });
        this.tails.set(key, job);
        this.pending.add(job);
    }
};
exports.AlertIncidentService = AlertIncidentService;
exports.AlertIncidentService = AlertIncidentService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [alert_incident_repository_1.AlertIncidentRepository, Object, alert_sender_1.AlertSender])
], AlertIncidentService);
