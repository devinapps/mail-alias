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
exports.LoginThrottleService = exports.OFFICE_SOURCE_THRESHOLD = exports.LOGIN_THROTTLE_LOGGER = exports.LOGIN_THROTTLE_OPTIONS = void 0;
const common_1 = require("@nestjs/common");
const login_throttle_repository_1 = require("./login-throttle.repository");
const session_service_1 = require("./session.service");
// SPEC-1/R-12, DSN-1/DM-11: tham số khóa tạm (login.*). Là đối tượng thường để test đổi thời gian khóa và danh sách IP văn phòng.
exports.LOGIN_THROTTLE_OPTIONS = Symbol('LOGIN_THROTTLE_OPTIONS');
exports.LOGIN_THROTTLE_LOGGER = Symbol('LOGIN_THROTTLE_LOGGER');
// SPEC-1/R-12: IP văn phòng khai trong cấu hình dùng ngưỡng 100 thay cho ngưỡng nguồn. Spec nêu giá trị này như hằng, không như tham số.
exports.OFFICE_SOURCE_THRESHOLD = 100;
const minutesOf = (lock) => Math.ceil((lock.lockedUntil.getTime() - lock.lockedAt.getTime()) / 60_000);
// Mọi hàm nhận `tx` chạy trong giao dịch của lượt đăng nhập (AuthService): ném lỗi ở đó sẽ rollback cả dòng thất bại lẫn audit, nên kết quả
// được trả về và lỗi 429 hay thất bại chung chỉ ném sau khi commit.
let LoginThrottleService = class LoginThrottleService {
    repository;
    options;
    clock;
    logger;
    constructor(repository, options, clock, logger) {
        this.repository = repository;
        this.options = options;
        this.clock = clock;
        this.logger = logger;
    }
    // Tài khoản hoặc nguồn đang bị khóa lúc này? Kiểm ngoài giao dịch, trước mọi việc tốn kém của request (hub, băm lại), để 429 không có
    // oracle thời gian.
    async isLocked(accountKey, sourceKey) {
        const now = this.clock.now();
        if (accountKey !== null && (await this.repository.isLocked('account', accountKey, now)))
            return true;
        return this.repository.isLocked('source', sourceKey, now);
    }
    // Giữ khóa tư vấn tài khoản rồi khóa tư vấn nguồn, luôn theo thứ tự này (DSN-1/RZ-12, không deadlock), rồi đọc lại login_lock: hai request
    // cùng chờ khóa không đếm thêm và không gia hạn khóa vừa đặt. `accountKey` là địa chỉ tra cứu được, kể cả khi mật khẩu rỗng (bảng R-01:
    // khóa đứng đầu, mọi lần thử bị 429); null khi địa chỉ rỗng hay không hợp lệ.
    async enter(tx, accountKey, sourceKey) {
        if (accountKey !== null)
            await this.repository.lock(tx, 'account', accountKey);
        await this.repository.lock(tx, 'source', sourceKey);
        const now = this.clock.now();
        const found = [
            accountKey === null ? null : await this.repository.findLock(tx, 'account', accountKey),
            await this.repository.findLock(tx, 'source', sourceKey),
        ];
        // `$t < locked_until`: lúc locked_until đúng thì đã mở.
        const active = found.filter((lock) => lock !== null && now < lock.lockedUntil);
        if (active.length === 0)
            return { now, lockedMinutes: null };
        const longest = active.reduce((a, b) => (b.lockedUntil > a.lockedUntil ? b : a));
        return { now, lockedMinutes: minutesOf(longest) };
    }
    // Ghi một lần thất bại (sai mật khẩu, hoặc đúng mật khẩu nhưng bị từ chối) và khóa khi đủ ngưỡng. `accountKey` null (mật khẩu hay địa chỉ
    // rỗng): chỉ đếm theo nguồn. Trả các khóa do chính lần này tạo: lần đó vẫn nhận thất bại chung, từ lần sau mới là 429.
    async recordFailure(tx, accountKey, sourceKey, now) {
        await this.repository.insertFailure(tx, accountKey, sourceKey, now);
        const lockedUntil = new Date(now.getTime() + this.options.lockSeconds * 1000);
        const created = [];
        if (accountKey !== null && (await this.repository.countAccountFailures(tx, accountKey, now, this.options.windowSeconds)) >= this.options.accountThreshold) {
            await this.repository.upsertLock(tx, 'account', accountKey, now, lockedUntil);
            created.push('account');
        }
        const threshold = this.options.officeSourceKeys.has(sourceKey) ? exports.OFFICE_SOURCE_THRESHOLD : this.options.sourceThreshold;
        if ((await this.repository.countSourceFailures(tx, sourceKey, now, this.options.windowSeconds)) >= threshold) {
            await this.repository.upsertLock(tx, 'source', sourceKey, now, lockedUntil);
            created.push('source');
        }
        return created;
    }
    // DSN-1/RZ-14: gỡ khóa tài khoản dưới khóa tư vấn của nó (lấy trước khi khóa dòng account, đúng thứ tự RZ-12); bộ đếm lần sai giữ nguyên.
    async clearAccountLock(tx, accountKey) {
        await this.repository.lock(tx, 'account', accountKey);
        await this.repository.deleteAccountLock(tx, accountKey);
    }
    // SPEC-1/R-12: đăng nhập thành công đặt lại bộ đếm của tài khoản, không đụng bộ đếm nguồn.
    async recordSuccess(tx, accountKey, now) {
        await this.repository.upsertReset(tx, accountKey, now);
    }
    // Một dòng log mỗi lần khóa, ghi SAU khi giao dịch commit (rollback thì không có khóa nào để ghi), không mang địa chỉ hay IP (địa chỉ không
    // tồn tại có thể là chuỗi người dùng gõ nhầm).
    logLocked(scope) {
        this.logger.warn({ scope, lockSeconds: this.options.lockSeconds }, 'Khóa tạm đăng nhập');
    }
};
exports.LoginThrottleService = LoginThrottleService;
exports.LoginThrottleService = LoginThrottleService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(exports.LOGIN_THROTTLE_OPTIONS)),
    __param(2, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __param(3, (0, common_1.Inject)(exports.LOGIN_THROTTLE_LOGGER)),
    __metadata("design:paramtypes", [login_throttle_repository_1.LoginThrottleRepository, Object, Object, Object])
], LoginThrottleService);
