"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConflictHolderError = exports.ReadBackTimeoutError = exports.systemClock = exports.READ_BACK_LIMIT_MS = void 0;
exports.googleErrorInfo = googleErrorInfo;
exports.confirmWithReadBack = confirmWithReadBack;
const gmail_mail_client_1 = require("./gmail-mail.client");
const google_errors_1 = require("./google-errors");
// PLAN-3/TK-07, DSN-1/RZ-27 (SPEC-2/R-06): một bước cấp phát chỉ tính là xong khi đọc lại từ Google thấy có hiệu lực, trong tối đa 10 phút
// tính từ lần gọi đầu của bước (đúng 10 phút 0 giây vẫn đạt). Mọi chờ đợi đi qua đồng hồ tiêm vào (ReadBackClock), không có timer thật trong
// logic, để test chạy bằng đồng hồ giả lập. Hàm không giữ và không ghi log token hay thân phản hồi của Google.
exports.READ_BACK_LIMIT_MS = 600_000;
// Lịch đọc lại: lần đầu đọc ngay, rồi chờ 1 giây, gấp đôi mỗi lần, tối đa 30 giây; lần đọc cuối rơi đúng vào hạn.
const POLL_START_MS = 1_000;
const POLL_MAX_MS = 30_000;
// Đồng hồ thật cho môi trường chạy; test tiêm đồng hồ giả lập thay thế.
exports.systemClock = {
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
// Hạn 10 phút đã hết mà đọc lại vẫn chưa thấy hiệu lực: nêu tên bước (SPEC-2/AC-64).
class ReadBackTimeoutError extends Error {
    step;
    constructor(step) {
        super(`Bước "${step}" không có hiệu lực trên Google sau ${exports.READ_BACK_LIMIT_MS / 1000} giây đọc lại`);
        this.step = step;
        this.name = 'ReadBackTimeoutError';
    }
}
exports.ReadBackTimeoutError = ReadBackTimeoutError;
// Google trả xung đột mà bên đang giữ địa chỉ không phải hub dự định (hoặc không tra ra bên giữ): thất bại ngay, nêu bên giữ
// (SPEC-2/AC-17, AC-139). `holder` là nhãn bên giữ do cổng tra trả về (tên hub...), không phải thông tin nhạy cảm.
class ConflictHolderError extends Error {
    step;
    holder;
    constructor(step, holder) {
        super(holder === undefined ? `Bước "${step}" xung đột: không xác định được bên đang giữ địa chỉ` : `Bước "${step}" xung đột: địa chỉ đang do ${holder} giữ`);
        this.step = step;
        this.holder = holder;
        this.name = 'ConflictHolderError';
    }
}
exports.ConflictHolderError = ConflictHolderError;
// Hai lớp lỗi cùng mang (status, reason): GoogleApiError (Directory, Groups Settings, send-as) và GmailApiError của GmailMailClient (PLAN-4,
// không có `detail`). Nhận cả hai ở đây thay vì chuẩn hóa trong google-errors.ts (ngoài Files của TK-07).
function googleErrorInfo(error) {
    if (error instanceof google_errors_1.GoogleApiError)
        return { status: error.status, reason: error.reason, ...(error.detail === undefined ? {} : { detail: error.detail }) };
    if (error instanceof gmail_mail_client_1.GmailApiError)
        return { status: error.status, reason: error.reason };
    return undefined;
}
const hasStatus = (error, status) => googleErrorInfo(error)?.status === status;
// confirmWithReadBack(step, first_call_at): chạy lệnh ghi (nếu có), rồi đọc lại tới khi có hiệu lực hoặc tới first_call_at + 600 s.
// `firstCallAt` là mốc (ms của đồng hồ tiêm vào) của lời gọi đầu tiên của bước, giữ nguyên qua các lần chạy lại.
async function confirmWithReadBack(step, firstCallAt, deps) {
    if (step.write) {
        try {
            await step.write();
        }
        catch (error) {
            if (!hasStatus(error, 409) || !step.conflict)
                throw error;
            // SPEC-2/R-06: xung đột chỉ được nhận khi đúng hub dự định đang giữ; còn lại thất bại ngay nêu bên giữ.
            const holder = await step.conflict.lookupHolder();
            if (holder !== undefined && holder === step.conflict.intendedHolder)
                return;
            throw new ConflictHolderError(step.name, holder);
        }
    }
    const deadline = firstCallAt + exports.READ_BACK_LIMIT_MS;
    let delay = POLL_START_MS;
    for (;;) {
        if (await readOnce(step))
            return;
        // SPEC-2/R-06: đúng hạn vẫn đạt (lần đọc cuối rơi đúng vào hạn), quá hạn thì báo lỗi nêu tên bước.
        const remaining = deadline - deps.clock.now();
        if (remaining <= 0)
            throw new ReadBackTimeoutError(step.name);
        await deps.clock.sleep(Math.min(delay, remaining));
        delay = Math.min(delay * 2, POLL_MAX_MS);
    }
}
async function readOnce(step) {
    try {
        return await step.read();
    }
    catch (error) {
        if (hasStatus(error, 404))
            return false;
        throw error;
    }
}
