import type { Pool } from 'pg';
import type { StagedFileCleaner } from '../../accounts/account-delete.service';
import { AUDIT_ACTIONS, type AuditService } from '../../audit/audit.service';
import { withTransaction } from '../../db/transaction';
import { replaceRestoredTables } from './table-replacer';

export interface RestoreInput {
  // người chạy lệnh ops (actor của audit)
  actor: string;
  // thời điểm khôi phục (target của audit)
  restorePoint: string;
}

// DSN-1/RZ-83, DSN-1/DEC-20: áp bản sao lưu (`source`, instance đã khôi phục) lên DB đang chạy trong một giao dịch duy nhất.
export class RestoreService {
  constructor(
    private readonly live: Pool,
    private readonly audit: AuditService,
    private readonly stagedFiles: StagedFileCleaner,
  ) {}

  // SPEC-4/R-07: lỗi giữa chừng thì withTransaction rollback, DB đang chạy không đổi. Không chạm audit_entry (ngoài một dòng
  // mới), security_history (ngoài cascade của tài khoản bị xóa), release và các bảng vận hành.
  async apply(source: Pool, input: RestoreInput): Promise<void> {
    await withTransaction(this.live, async (tx) => {
      // SPEC-4/R-07, DSN-1/RZ-83 (1): mật khẩu và vai trò quay về bản sao lưu, mọi phiên cũ bị xóa.
      await tx.query('DELETE FROM session');
      // DSN-1/RZ-83 (3)
      await replaceRestoredTables(source, tx, this.stagedFiles);
      // SPEC-4/R-18, DSN-1/RZ-83 (4): đúng một audit backup_restored.
      await this.audit.append({ actor: input.actor, target: input.restorePoint, action: AUDIT_ACTIONS.backupRestored, result: 'success' }, tx);
    });
  }
}
