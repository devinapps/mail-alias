import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

// Pool kết nối bằng role dọn audit (`mailalias_audit_cleanup`: chỉ DELETE và SELECT trên audit_entry, DSN-1/DM-12). Chuỗi kết nối chứa mật khẩu
// nên đọc từ biến môi trường AUDIT_CLEANUP_DATABASE_URL (pipeline lấy từ SSM, DSN-1/DEC-23); thiếu thì không có pool và job không được đăng ký.
export const AUDIT_CLEANUP_POOL = Symbol('AUDIT_CLEANUP_POOL');
export const AUDIT_CLEANUP_DATABASE_URL_ENV = 'AUDIT_CLEANUP_DATABASE_URL';

@Injectable()
export class AuditCleanupRepository {
  // Role dọn audit chỉ có quyền trên audit_entry (không cấp thêm DELETE cho role api hay role dọn); announcement xóa qua pool chính của ứng dụng.
  constructor(
    @Inject(AUDIT_CLEANUP_POOL) private readonly pool: Pick<Pool, 'query'>,
    @Optional() @Inject(PG_POOL) private readonly mainPool?: Pick<Pool, 'query'>,
  ) {}

  // SPEC-1/R-19, DSN-1/RZ-19, SPEC-4/T-10: bản ghi bị xóa khi tới đúng cùng ngày và cùng giờ năm sau theo múi giờ công ty (so cả ngày lẫn giờ, không
  // so ngày); bản ghi ngày 29 tháng 2 lúc 10 giờ bị xóa lúc 10 giờ ngày 28 tháng 2 năm sau. `now` do người gọi truyền (đồng hồ app) để test được mốc giờ.
  async deleteExpired(now: Date, timezone: string): Promise<number> {
    const result = await this.pool.query(
      "DELETE FROM audit_entry WHERE (at AT TIME ZONE $2::text) + interval '1 year' <= ($1::timestamptz AT TIME ZONE $2::text)",
      [now, timezone],
    );
    return result.rowCount ?? 0;
  }

  // DSN-1/DM-21: announcement quá một năm theo created_at (cùng mốc giờ công ty); announcement_failure đi theo ON DELETE CASCADE. Không chạm security_history.
  async deleteExpiredAnnouncements(now: Date, timezone: string): Promise<number> {
    if (this.mainPool === undefined) return 0;
    const result = await this.mainPool.query(
      "DELETE FROM announcement WHERE (created_at AT TIME ZONE $2::text) + interval '1 year' <= ($1::timestamptz AT TIME ZONE $2::text)",
      [now, timezone],
    );
    return result.rowCount ?? 0;
  }
}
