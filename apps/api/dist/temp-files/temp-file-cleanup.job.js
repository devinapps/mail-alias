"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TempFileCleanupJob = void 0;
const staged_file_repository_1 = require("./staged-file.repository");
const temp_file_store_1 = require("./temp-file-store");
// SPEC-3/R-20, AC-46, DSN-1/DEC-21, RZ-64: mỗi 1 phút xóa bản tạm không dùng quá 59 phút (dòng staged_file và byte trên đĩa).
// Lượt lỡ không cần bù: lượt sau quét cùng điều kiện. Job chưa đăng ký vào worker (mail-jobs.module.ts ngoài Files của PLAN-4/TK-42).
class TempFileCleanupJob {
    name = 'temp-file-cleanup';
    schedule = '* * * * *';
    catchUp = false;
    repository;
    // Chỉ dùng remove theo disk_path đã lưu nên không cần thư mục tạm.
    store = new temp_file_store_1.TempFileStore('');
    constructor(pool) {
        this.repository = new staged_file_repository_1.StagedFileRepository(pool);
    }
    async run(_context) {
        await this.cleanup(new Date());
    }
    // Trả số bản đã xóa. `now` truyền vào để test dùng đồng hồ giả lập.
    async cleanup(now) {
        const paths = await this.repository.deleteExpired(now);
        await Promise.all(paths.map((path) => this.store.remove(path)));
        return paths.length;
    }
}
exports.TempFileCleanupJob = TempFileCleanupJob;
