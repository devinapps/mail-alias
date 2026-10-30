import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';

// Pool kết nối bằng role dọn audit (`mailalias_audit_cleanup`: chỉ DELETE và SELECT trên audit_entry, DSN-1/DM-12). Chuỗi kết nối chứa mật khẩu
// nên đọc từ biến môi trường AUDIT_CLEANUP_DATABASE_URL (pipeline lấy từ SSM, DSN-1/DEC-23); thiếu thì không có pool và job không được đăng ký.
export const AUDIT_CLEANUP_POOL = Symbol('AUDIT_CLEANUP_POOL');
export const AUDIT_CLEANUP_DATABASE_URL_ENV = 'AUDIT_CLEANUP_DATABASE_URL';

@Injectable()
export class AuditCleanupRepository {
  constructor(@Inject(AUDIT_CLEANUP_POOL) private readonly pool: Pick<Pool, 'query'>) {}

  // SPEC-1/R-19, DSN-1/RZ-19, SPEC-4/T-10: bản ghi bị xóa khi tới đúng cùng ngày và cùng giờ năm sau theo múi giờ công ty (so cả ngày lẫn giờ, không
  // so ngày); bản ghi ngày 29 tháng 2 lúc 10 giờ bị xóa lúc 10 giờ ngày 28 tháng 2 năm sau. `now` do người gọi truyền (đồng hồ app) để test được mốc giờ.
  async deleteExpired(now: Date, timezone: string): Promise<number> {
    const result = await this.pool.query(
      "DELETE FROM audit_entry WHERE (at AT TIME ZONE $2::text) + interval '1 year' <= ($1::timestamptz AT TIME ZONE $2::text)",
      [now, timezone],
    );
    return result.rowCount ?? 0;
  }
}
