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
exports.LoginThrottleCleanupJob = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
const login_throttle_service_1 = require("./login-throttle.service");
const session_service_1 = require("./session.service");
// Khe của PLAN-2/TK-06: login_failure, login_lock và login_account_reset chỉ lớn lên nếu không dọn. Mọi dòng bị xóa ở đây đều không còn được đếm nữa
// nên kết quả khóa tạm không đổi: lần thất bại chỉ được đếm khi at > t - cửa sổ, khóa chỉ có hiệu lực khi t < locked_until, mốc đặt lại chỉ có tác dụng khi
// lớn hơn t - cửa sổ, với t là đồng hồ app của lượt đăng nhập. Lập luận đó đúng khi mọi tiến trình dùng cùng một đồng hồ; BUFFER_MS chừa chỗ cho đồng hồ của
// worker nhanh hơn đồng hồ api vài chục giây.
// Đệm an toàn về đồng hồ: chỉ xóa dòng cũ hơn cửa sổ (hoặc đã hết hạn) cộng thêm chừng này.
const BUFFER_MS = 60_000;
let LoginThrottleCleanupJob = class LoginThrottleCleanupJob {
    pool;
    clock;
    options;
    name = 'login-throttle-cleanup';
    // Không có giờ cố định (trường giờ là `*`) nên scheduler tính theo UTC; lượt lỡ không cần chạy bù, lượt sau dọn luôn.
    schedule = '10 * * * *';
    catchUp = false;
    constructor(pool, clock, options) {
        this.pool = pool;
        this.clock = clock;
        this.options = options;
    }
    async run({ logger }) {
        const now = this.clock.now();
        const cutoff = new Date(now.getTime() - this.options.windowSeconds * 1000 - BUFFER_MS);
        const failures = await this.pool.query('DELETE FROM login_failure WHERE at <= $1', [cutoff]);
        const locks = await this.pool.query('DELETE FROM login_lock WHERE locked_until <= $1', [new Date(now.getTime() - BUFFER_MS)]);
        const resets = await this.pool.query('DELETE FROM login_account_reset WHERE reset_at <= $1', [cutoff]);
        logger.info({ failures: failures.rowCount, locks: locks.rowCount, resets: resets.rowCount }, 'Đã dọn bảng khóa tạm đăng nhập');
    }
};
exports.LoginThrottleCleanupJob = LoginThrottleCleanupJob;
exports.LoginThrottleCleanupJob = LoginThrottleCleanupJob = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __param(2, (0, common_1.Inject)(login_throttle_service_1.LOGIN_THROTTLE_OPTIONS)),
    __metadata("design:paramtypes", [Function, Object, Object])
], LoginThrottleCleanupJob);
