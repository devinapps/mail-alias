"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuotaService = exports.QuotaReason = exports.DEFAULT_UNSENT_LIMIT_BYTES = void 0;
const error_codes_1 = require("../common/errors/error-codes");
const temp_file_store_1 = require("./temp-file-store");
// SPEC-3/R-19: 50 MB là 52 428 800 byte. DSN-1/DM-40: mặc định của limits.unsent_upload_per_alias_bytes.
exports.DEFAULT_UNSENT_LIMIT_BYTES = 52_428_800;
// Lý do từ chối nằm trong details.reason để client hiện thông báo đúng loại (bảng quyết định R-19).
exports.QuotaReason = {
    MESSAGE_TOTAL: 'MESSAGE_TOTAL_EXCEEDED',
    UNSENT_TOTAL: 'UNSENT_TOTAL_EXCEEDED',
};
// DSN-1/DM-32, RZ-63: tổng không lưu cột riêng; SUM(size) trên staged_file đọc trong giao dịch khóa dòng tài khoản alias,
// nên hai tệp tải song song của một alias không cùng vượt hạn mức.
class QuotaService {
    pool;
    unsentLimit;
    constructor(pool, unsentLimit = exports.DEFAULT_UNSENT_LIMIT_BYTES) {
        this.pool = pool;
        this.unsentLimit = unsentLimit;
    }
    // Kiểm hạn mức rồi giữ chỗ (chèn dòng staged_file với kích thước khai báo) trong cùng giao dịch.
    async reserve(file) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            await client.query('SELECT id FROM account WHERE id = $1 FOR UPDATE', [file.aliasId]);
            const { rows } = await client.query(`SELECT COALESCE(SUM(size) FILTER (WHERE draft_id = $2), 0) AS message, COALESCE(SUM(size), 0) AS unsent FROM staged_file WHERE alias_id = $1`, [file.aliasId, file.draftId]);
            // Thứ tự của bảng quyết định R-19: tổng thư trước, rồi tổng chưa gửi.
            // SPEC-3/R-19: tổng đúng 26 214 400 hay 52 428 800 byte còn được nhận.
            if (Number(rows[0].message) + file.size > temp_file_store_1.MAX_UPLOAD_BYTES)
                throw new error_codes_1.AppError(error_codes_1.ErrorCode.PAYLOAD_TOO_LARGE, 413, { reason: exports.QuotaReason.MESSAGE_TOTAL });
            if (Number(rows[0].unsent) + file.size > this.unsentLimit)
                throw new error_codes_1.AppError(error_codes_1.ErrorCode.PAYLOAD_TOO_LARGE, 413, { reason: exports.QuotaReason.UNSENT_TOTAL });
            await client.query(`INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [file.id, file.aliasId, file.draftId, file.originalName, file.size, file.contentType, file.diskPath]);
            await client.query('COMMIT');
        }
        catch (error) {
            await client.query('ROLLBACK').catch(() => undefined);
            throw error;
        }
        finally {
            client.release();
        }
    }
}
exports.QuotaService = QuotaService;
