"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StagedFileCleanerImpl = void 0;
// DSN-1/CMP-12, RZ-29, PLAN-3/TK-19: cổng dọn tệp tạm khi xóa cứng alias. Khóa ngoại staged_file.alias_id là RESTRICT, nên dòng phải mất trước dòng account:
// xóa mọi dòng staged_file của alias trong giao dịch của AccountDeleteService rồi xóa tệp trên đĩa theo disk_path đã lưu. Tệp mất khi giao dịch sau đó lùi
// lại thì lần xóa kế tiếp vẫn xóa được (xóa tệp không có là no-op), và alias đang bị xóa không còn cần tệp.
class StagedFileCleanerImpl {
    store;
    constructor(store) {
        this.store = store;
    }
    async removeAllForAlias(aliasId, tx) {
        const { rows } = await tx.query('DELETE FROM staged_file WHERE alias_id = $1 RETURNING disk_path', [aliasId]);
        await Promise.all(rows.map((row) => this.store.remove(row.disk_path)));
    }
}
exports.StagedFileCleanerImpl = StagedFileCleanerImpl;
