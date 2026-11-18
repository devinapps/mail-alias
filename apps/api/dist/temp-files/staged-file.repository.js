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
exports.StagedFileRepository = exports.STAGED_FILE_TTL_MS = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
// SPEC-3/R-20, DSN-1/DEC-21: bản tạm chỉ còn dùng được khi last_used_at không quá 59 phút trước.
exports.STAGED_FILE_TTL_MS = 59 * 60 * 1000;
// DSN-1/DM-31: metadata tệp tạm. Mọi tra cứu theo id kèm alias_id (SPEC-3/R-04): của alias khác coi như không có.
let StagedFileRepository = class StagedFileRepository {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async insert(file) {
        await this.pool.query(`INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [file.id, file.aliasId, file.draftId, file.originalName, file.size, file.contentType, file.diskPath]);
    }
    async find(aliasId, id) {
        const { rows } = await this.pool.query('SELECT id, alias_id, size, bytes_received, disk_path FROM staged_file WHERE id = $1 AND alias_id = $2', [id, aliasId]);
        const row = rows[0];
        return row && { id: row.id, aliasId: row.alias_id, size: Number(row.size), bytesReceived: Number(row.bytes_received), diskPath: row.disk_path };
    }
    // Mỗi lần ghi là một lần dùng (SPEC-3/R-20): last_used_at đặt lại.
    async setReceived(id, bytesReceived) {
        await this.pool.query('UPDATE staged_file SET bytes_received = $2, last_used_at = now() WHERE id = $1', [id, bytesReceived]);
    }
    async delete(id) {
        await this.pool.query('DELETE FROM staged_file WHERE id = $1', [id]);
    }
    // SPEC-3/R-20: lần gửi (kể cả lỗi) là một lần dùng. Chỉ bản còn hạn được đặt lại last_used_at và trả về; bản quá hạn coi như không còn.
    // UPDATE khóa dòng nên không tranh chấp được với lượt dọn đang xóa cùng bản.
    static async touchUsable(db, aliasId, ids, now) {
        const { rows } = await db.query('UPDATE staged_file SET last_used_at = $3 WHERE alias_id = $1 AND id = ANY($2::uuid[]) AND last_used_at >= $4 RETURNING id', [aliasId, ids, now, new Date(now.getTime() - exports.STAGED_FILE_TTL_MS)]);
        return rows.map((row) => row.id);
    }
    // DSN-1/RZ-64: xóa bản không dùng quá 59 phút, trả đường dẫn đĩa của các bản đã xóa.
    async deleteExpired(now) {
        const { rows } = await this.pool.query('DELETE FROM staged_file WHERE last_used_at < $1 RETURNING disk_path', [new Date(now.getTime() - exports.STAGED_FILE_TTL_MS)]);
        return rows.map((row) => row.disk_path);
    }
};
exports.StagedFileRepository = StagedFileRepository;
exports.StagedFileRepository = StagedFileRepository = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __metadata("design:paramtypes", [Function])
], StagedFileRepository);
