"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InMemoryWorkspacePreparer = exports.WORKSPACE_PREPARER = exports.DEFERRED_NOTE = void 0;
// DSN-1/RZ-25: bước `calendar` và `drive_folder` đi qua cổng này. DSN-1 chưa nêu API Calendar hay Drive, mạo danh ai, tên lịch và thư mục
// (xem Notes của PLAN-3), nên chưa có bản gọi Google thật; chỉ có bản giả bên dưới.
// PLAN-3/TK-54: dấu ghi vào provisioning_step.error_text của bước `done` khi preparer chỉ hoãn (không gọi Google); bản Google thật lọc dòng mang dấu này để chạy bù.
exports.DEFERRED_NOTE = 'chưa thực hiện (hoãn cho MVP)';
exports.WORKSPACE_PREPARER = Symbol('WORKSPACE_PREPARER');
// Bản giả trong bộ nhớ. `neverVisible`: đọc lại không bao giờ thấy (để thử hạn 10 phút).
class InMemoryWorkspacePreparer {
    options;
    calls = [];
    calendars = new Set();
    folders = new Set();
    constructor(options = {}) {
        this.options = options;
    }
    async ensureCalendar(_flow, target) {
        this.calls.push(['calendar', target.address]);
        this.calendars.add(target.address);
    }
    async hasCalendar(_flow, target) {
        return this.options.neverVisible !== true && this.calendars.has(target.address);
    }
    async ensureDriveFolder(_flow, target) {
        this.calls.push(['drive_folder', target.address]);
        this.folders.add(target.address);
    }
    async hasDriveFolder(_flow, target) {
        return this.options.neverVisible !== true && this.folders.has(target.address);
    }
}
exports.InMemoryWorkspacePreparer = InMemoryWorkspacePreparer;
