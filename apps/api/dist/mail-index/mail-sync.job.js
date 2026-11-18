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
exports.MailSyncJob = void 0;
const common_1 = require("@nestjs/common");
const sync_service_1 = require("./sync.service");
const watch_service_1 = require("./watch.service");
// DSN-1/RSK-02, DSN-1/CMP-07: đồng bộ bù định kỳ theo historyId cho mọi hub đang bật, rồi đăng ký hoặc gia hạn users.watch.
// Chu kỳ 5 phút là lựa chọn của người làm (spec chỉ nói "định kỳ"). Trường giờ là `*` nên scheduler tính theo UTC.
// Chạy bù lúc khởi động: lượt lỡ lúc worker tắt là đúng lúc push có thể đã mất.
let MailSyncJob = class MailSyncJob {
    sync;
    watch;
    name = 'mail-sync';
    schedule = '*/5 * * * *';
    catchUp = true;
    constructor(sync, watch) {
        this.sync = sync;
        this.watch = watch;
    }
    // Mỗi hub xử lý riêng: hub lỗi chỉ được log, các hub khác vẫn chạy. Còn hub lỗi thì cuối cùng job ném lỗi (không ghi job_run, nên
    // chạy bù lúc khởi động còn thấy mốc này chưa xong). Log chỉ mang id hub, không mang địa chỉ.
    async run({ logger }) {
        let failed = 0;
        for (const hub of await this.sync.enabledHubs()) {
            let outcome;
            let watch;
            let hubFailed = false;
            try {
                outcome = await this.sync.syncHub(hub);
            }
            catch (error) {
                hubFailed = true;
                logger.error({ hubId: hub.id, err: error }, 'Đồng bộ hub lỗi');
            }
            // Sync lỗi không được làm mất gia hạn watch: một thư độc làm sync lỗi mãi thì watch hết hạn sau 7 ngày và push mất.
            try {
                watch = await this.watch.renewIfDue(hub);
            }
            catch (error) {
                hubFailed = true;
                logger.error({ hubId: hub.id, err: error }, 'Gia hạn watch của hub lỗi');
            }
            if (hubFailed)
                failed += 1;
            else
                logger.info({ hubId: hub.id, outcome, watch }, 'Đã đồng bộ hub');
        }
        if (failed > 0)
            throw new Error(`mail-sync: ${failed} hub lỗi`);
    }
};
exports.MailSyncJob = MailSyncJob;
exports.MailSyncJob = MailSyncJob = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(sync_service_1.SyncService)),
    __param(1, (0, common_1.Inject)(watch_service_1.WatchService)),
    __metadata("design:paramtypes", [sync_service_1.SyncService,
        watch_service_1.WatchService])
], MailSyncJob);
