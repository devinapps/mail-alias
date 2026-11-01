import { AppError } from '../common/errors/error-codes';
import { LockBusyError, selectForUpdate, type Tx } from '../db/transaction';
import { processing } from '../provisioning/address-lock';

// Mã 409 do người làm đặt (SPEC-2/R-10, R-08): tắt chính mình, tắt hoặc xóa admin enabled cuối cùng. Cùng mã với LAST_ADMIN của thu hồi vai trò.
export const CANNOT_DISABLE_SELF = 'CANNOT_DISABLE_SELF';
export const LAST_ADMIN = 'LAST_ADMIN';

// DSN-1/RZ-29, RZ-31, SPEC-2/R-10: gọi trong giao dịch sắp tắt hoặc xóa `targetId`. Khóa mọi dòng admin enabled bằng FOR UPDATE NOWAIT
// (khóa bận → 409 "đang xử lý", không chờ), rồi đếm admin enabled khác đích: dưới 1 thì từ chối. Khóa giữ tới hết giao dịch nên hai admin
// tắt hoặc xóa nhau cùng lúc được tuần tự hóa, bên đến sau bị từ chối. Đích không phải admin enabled thì không ảnh hưởng số admin, không cần khóa.
export async function assertAnotherAdminEnabled(tx: Tx, targetId: string): Promise<void> {
  // Đọc không khóa để tắt hay xóa alias thường không tranh khóa với nhau; kiểm lại dưới khóa bên dưới.
  const probe = await tx.query("SELECT 1 FROM account WHERE id = $1 AND role = 'admin' AND state = 'enabled'", [targetId]);
  if (probe.rowCount === 0) return;
  let ids: string[];
  try {
    const { rows } = await selectForUpdate<{ id: string }>(tx, "SELECT id FROM account WHERE role = 'admin' AND state = 'enabled' ORDER BY id", [], { nowait: true });
    ids = rows.map((row) => row.id);
  } catch (error) {
    if (error instanceof LockBusyError) throw processing();
    throw error;
  }
  if (!ids.includes(targetId)) return;
  // SPEC-2/R-10, R-08: phải còn ít nhất một admin enabled khác.
  if (ids.filter((id) => id !== targetId).length < 1) throw new AppError(LAST_ADMIN, 409);
}
