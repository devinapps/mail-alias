"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LAST_ADMIN = exports.CANNOT_DISABLE_SELF = void 0;
exports.assertAnotherAdminEnabled = assertAnotherAdminEnabled;
const error_codes_1 = require("../common/errors/error-codes");
const transaction_1 = require("../db/transaction");
const address_lock_1 = require("../provisioning/address-lock");
// Mã 409 do người làm đặt (SPEC-2/R-10, R-08): tắt chính mình, tắt hoặc xóa admin enabled cuối cùng. Cùng mã với LAST_ADMIN của thu hồi vai trò.
exports.CANNOT_DISABLE_SELF = 'CANNOT_DISABLE_SELF';
exports.LAST_ADMIN = 'LAST_ADMIN';
// DSN-1/RZ-29, RZ-31, SPEC-2/R-10: gọi trong giao dịch sắp tắt hoặc xóa `targetId`. Khóa mọi dòng admin enabled bằng FOR UPDATE NOWAIT
// (khóa bận → 409 "đang xử lý", không chờ), rồi đếm admin enabled khác đích: dưới 1 thì từ chối. Khóa giữ tới hết giao dịch nên hai admin
// tắt hoặc xóa nhau cùng lúc được tuần tự hóa, bên đến sau bị từ chối. Đích không phải admin enabled thì không ảnh hưởng số admin, không cần khóa.
async function assertAnotherAdminEnabled(tx, targetId) {
    // Đọc không khóa để tắt hay xóa alias thường không tranh khóa với nhau; kiểm lại dưới khóa bên dưới.
    const probe = await tx.query("SELECT 1 FROM account WHERE id = $1 AND role = 'admin' AND state = 'enabled'", [targetId]);
    if (probe.rowCount === 0)
        return;
    let ids;
    try {
        const { rows } = await (0, transaction_1.selectForUpdate)(tx, "SELECT id FROM account WHERE role = 'admin' AND state = 'enabled' ORDER BY id", [], { nowait: true });
        ids = rows.map((row) => row.id);
    }
    catch (error) {
        if (error instanceof transaction_1.LockBusyError)
            throw (0, address_lock_1.processing)();
        throw error;
    }
    if (!ids.includes(targetId))
        return;
    // SPEC-2/R-10, R-08: phải còn ít nhất một admin enabled khác.
    if (ids.filter((id) => id !== targetId).length < 1)
        throw new error_codes_1.AppError(exports.LAST_ADMIN, 409);
}
