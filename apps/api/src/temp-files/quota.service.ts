import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import type { NewStagedFile } from './staged-file.repository';
import { MAX_UPLOAD_BYTES } from './temp-file-store';

// SPEC-3/R-19: 50 MB là 52 428 800 byte. DSN-1/DM-40: mặc định của limits.unsent_upload_per_alias_bytes.
export const DEFAULT_UNSENT_LIMIT_BYTES = 52_428_800;

// Lý do từ chối nằm trong details.reason để client hiện thông báo đúng loại (bảng quyết định R-19).
export const QuotaReason = {
  MESSAGE_TOTAL: 'MESSAGE_TOTAL_EXCEEDED',
  UNSENT_TOTAL: 'UNSENT_TOTAL_EXCEEDED',
} as const;

// DSN-1/DM-32, RZ-63: tổng không lưu cột riêng; SUM(size) trên staged_file đọc trong giao dịch khóa dòng tài khoản alias,
// nên hai tệp tải song song của một alias không cùng vượt hạn mức.
export class QuotaService {
  constructor(
    private readonly pool: Pool,
    private readonly unsentLimit: number = DEFAULT_UNSENT_LIMIT_BYTES,
  ) {}

  // Kiểm hạn mức rồi giữ chỗ (chèn dòng staged_file với kích thước khai báo) trong cùng giao dịch.
  async reserve(file: NewStagedFile): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM account WHERE id = $1 FOR UPDATE', [file.aliasId]);
      const { rows } = await client.query<{ message: string; unsent: string }>(
        `SELECT COALESCE(SUM(size) FILTER (WHERE draft_id = $2), 0) AS message, COALESCE(SUM(size), 0) AS unsent FROM staged_file WHERE alias_id = $1`,
        [file.aliasId, file.draftId],
      );
      // Thứ tự của bảng quyết định R-19: tổng thư trước, rồi tổng chưa gửi.
      // SPEC-3/R-19: tổng đúng 26 214 400 hay 52 428 800 byte còn được nhận.
      if (Number(rows[0]!.message) + file.size > MAX_UPLOAD_BYTES) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413, { reason: QuotaReason.MESSAGE_TOTAL });
      if (Number(rows[0]!.unsent) + file.size > this.unsentLimit) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413, { reason: QuotaReason.UNSENT_TOTAL });
      await client.query(
        `INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [file.id, file.aliasId, file.draftId, file.originalName, file.size, file.contentType, file.diskPath],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
