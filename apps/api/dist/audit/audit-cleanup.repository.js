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
exports.AuditCleanupRepository = exports.AUDIT_CLEANUP_DATABASE_URL_ENV = exports.AUDIT_CLEANUP_POOL = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// Pool kết nối bằng role dọn audit (`mailalias_audit_cleanup`: chỉ DELETE và SELECT trên audit_entry, DSN-1/DM-12). Chuỗi kết nối chứa mật khẩu
// nên đọc từ biến môi trường AUDIT_CLEANUP_DATABASE_URL (pipeline lấy từ SSM, DSN-1/DEC-23); thiếu thì không có pool và job không được đăng ký.
exports.AUDIT_CLEANUP_POOL = Symbol('AUDIT_CLEANUP_POOL');
exports.AUDIT_CLEANUP_DATABASE_URL_ENV = 'AUDIT_CLEANUP_DATABASE_URL';
let AuditCleanupRepository = class AuditCleanupRepository {
    pool;
    mainPool;
    // Role dọn audit chỉ có quyền trên audit_entry (không cấp thêm DELETE cho role api hay role dọn); announcement xóa qua pool chính của ứng dụng.
    constructor(pool, mainPool) {
        this.pool = pool;
        this.mainPool = mainPool;
    }
    // SPEC-1/R-19, DSN-1/RZ-19, SPEC-4/T-10: bản ghi bị xóa khi tới đúng cùng ngày và cùng giờ năm sau theo múi giờ công ty (so cả ngày lẫn giờ, không
    // so ngày); bản ghi ngày 29 tháng 2 lúc 10 giờ bị xóa lúc 10 giờ ngày 28 tháng 2 năm sau. `now` do người gọi truyền (đồng hồ app) để test được mốc giờ.
    async deleteExpired(now, timezone) {
        const result = await this.pool.query("DELETE FROM audit_entry WHERE (at AT TIME ZONE $2::text) + interval '1 year' <= ($1::timestamptz AT TIME ZONE $2::text)", [now, timezone]);
        return result.rowCount ?? 0;
    }
    // DSN-1/DM-21: announcement quá một năm theo created_at (cùng mốc giờ công ty); announcement_failure đi theo ON DELETE CASCADE. Không chạm security_history.
    async deleteExpiredAnnouncements(now, timezone) {
        if (this.mainPool === undefined)
            return 0;
        const result = await this.mainPool.query("DELETE FROM announcement WHERE (created_at AT TIME ZONE $2::text) + interval '1 year' <= ($1::timestamptz AT TIME ZONE $2::text)", [now, timezone]);
        return result.rowCount ?? 0;
    }
};
exports.AuditCleanupRepository = AuditCleanupRepository;
exports.AuditCleanupRepository = AuditCleanupRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(exports.AUDIT_CLEANUP_POOL)),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Object, Object])
], AuditCleanupRepository);
