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
exports.AlertIncidentRepository = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// DSN-1/DM-46: một dòng cho mỗi sự cố, khóa (subject_kind, subject, check_name), tối đa một sự cố chưa resolved mỗi khóa (chỉ mục duy nhất từng phần).
let AlertIncidentRepository = class AlertIncidentRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    // Mở sự cố nếu chưa có sự cố chưa resolved cùng khóa; true cho đúng một người gọi khi nhiều lời gọi chạy song song (người đó gửi thư bắt đầu).
    async open(kind, subject, check, at) {
        const { rowCount } = await this.pool.query(`INSERT INTO alert_incident (subject_kind, subject, check_name, started_at, last_notified_at) VALUES ($1, $2, $3, $4, $4)
       ON CONFLICT (subject_kind, subject, check_name) WHERE resolved_at IS NULL DO NOTHING`, [kind, subject, check, at]);
        return rowCount === 1;
    }
    // Nhận quyền gửi thư nhắc: chỉ khi lần gửi trước (last_notified_at, kể cả lần gửi lỗi) cách đây ít nhất `seconds`; một UPDATE nguyên tử nên song song vẫn một người nhận.
    async claimRenotify(kind, subject, check, at, seconds) {
        const { rowCount } = await this.pool.query(`UPDATE alert_incident SET last_notified_at = $4
        WHERE subject_kind = $1 AND subject = $2 AND check_name = $3 AND resolved_at IS NULL
          AND ($4::timestamptz - last_notified_at) >= make_interval(secs => $5::double precision)`, [kind, subject, check, at, seconds]);
        return rowCount === 1;
    }
    // Đóng sự cố chưa resolved của khóa (nếu có); lần mở sau là sự cố mới và gửi thư bắt đầu mới.
    async resolve(kind, subject, check, at) {
        await this.pool.query('UPDATE alert_incident SET resolved_at = $4 WHERE subject_kind = $1 AND subject = $2 AND check_name = $3 AND resolved_at IS NULL', [kind, subject, check, at]);
    }
    async hubAddress(hubId) {
        const { rows } = await this.pool.query('SELECT address FROM hub WHERE id = $1', [hubId]);
        return rows[0]?.address ?? null;
    }
};
exports.AlertIncidentRepository = AlertIncidentRepository;
exports.AlertIncidentRepository = AlertIncidentRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], AlertIncidentRepository);
