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
exports.ResetNoticesService = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../common/config/config.module");
const db_module_1 = require("../db/db.module");
const session_service_1 = require("./session.service");
// SPEC-1/R-15: thông báo liệt kê mọi lần admin đặt lại mật khẩu trong 30 ngày gần nhất, ở mọi lần đăng nhập, không tắt được.
// Tính bằng giờ (720) để cửa sổ không lệch theo múi giờ của phiên PostgreSQL (make_interval(days) đổi ngày theo múi giờ có DST).
const WINDOW_HOURS = 30 * 24;
let ResetNoticesService = class ResetNoticesService {
    pool;
    clock;
    config;
    constructor(pool, clock, config) {
        this.pool = pool;
        this.clock = clock;
        this.config = config;
    }
    // Lần cách đúng 30 ngày không còn hiện (at > now - 30 ngày). Không có hàm đóng hay xóa thông báo: chỉ đọc.
    async forAccount(accountId) {
        const { rows } = await this.pool.query(`SELECT admin_address, at FROM password_reset_notice
        WHERE account_id = $1 AND at > $2::timestamptz - make_interval(hours => $3::int)
        ORDER BY at, id`, [accountId, this.clock.now(), WINDOW_HOURS]);
        return rows.map((row) => ({ adminAddress: row.admin_address, at: row.at.toISOString(), text: this.sentence(row.admin_address, row.at) }));
    }
    // "<admin> đặt lại mật khẩu lúc HH:mm ngày DD/MM/YYYY" theo company.timezone.
    sentence(admin, at) {
        const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: this.config.company.timezone,
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
        }).formatToParts(at);
        const part = (type) => parts.find((entry) => entry.type === type)?.value ?? '';
        return `${admin} đặt lại mật khẩu lúc ${part('hour')}:${part('minute')} ngày ${part('day')}/${part('month')}/${part('year')}`;
    }
};
exports.ResetNoticesService = ResetNoticesService;
exports.ResetNoticesService = ResetNoticesService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(session_service_1.SESSION_CLOCK)),
    __param(2, (0, common_1.Inject)(config_module_1.CONFIG)),
    __metadata("design:paramtypes", [Function, Object, Object])
], ResetNoticesService);
