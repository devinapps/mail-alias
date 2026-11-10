"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SEND_AS_BACKOFF_MS = void 0;
exports.createSendAsWithRetry = createSendAsWithRetry;
const read_back_1 = require("./read-back");
// PLAN-3/TK-07, DSN-1/RZ-27 (SPEC-2/R-06): đăng ký send-as chỉ thử lại lỗi "sendAsEmail is not a valid user or group" (group chưa lan
// truyền tới Gmail) với back-off 0; 1,5; 3; 5 giây, tức tối đa 4 lần thử; lỗi khác (thiếu quyền, xung đột, ...) báo ngay ở lần đầu.
// Chờ đi qua đồng hồ tiêm vào. Hết lịch mà vẫn lỗi câu đó thì ném lại lỗi cuối của Google.
exports.SEND_AS_BACKOFF_MS = [0, 1_500, 3_000, 5_000];
const RETRYABLE_SENTENCE = 'sendAsEmail is not a valid user or group';
function isNotValidUserOrGroup(error) {
    return (0, read_back_1.googleErrorInfo)(error)?.detail?.toLowerCase().includes(RETRYABLE_SENTENCE.toLowerCase()) === true;
}
async function createSendAsWithRetry(client, ref, input, deps) {
    for (let attempt = 0;; attempt += 1) {
        const wait = exports.SEND_AS_BACKOFF_MS[attempt] ?? 0;
        if (wait > 0)
            await deps.clock.sleep(wait);
        try {
            return await client.createSendAs(ref, input);
        }
        catch (error) {
            if (!isNotValidUserOrGroup(error) || attempt + 1 >= exports.SEND_AS_BACKOFF_MS.length)
                throw error;
        }
    }
}
