"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.previousMark = previousMark;
const croner_1 = require("croner");
const job_registry_1 = require("./job-registry");
// DSN-1/CMP-13, DEC-06: mốc lịch gần nhất đã qua của một job, để chạy bù lúc khởi động.
// Dùng cùng quy tắc múi giờ của scheduler (scheduleTimezone: lịch dưới một ngày tính theo UTC, lịch có giờ cố định tính
// theo múi giờ công ty), nên mốc trả về là đúng giá trị mà scheduler đã hoặc sẽ ghi vào job_run.scheduled_for.
//
// Mốc không muộn hơn `now` (đúng mốc thì lấy chính mốc đó, khác nextMark là chặt): scheduler chỉ hẹn mốc SAU lúc
// khởi động, nên mốc trùng đúng giây khởi động chỉ chạy bù mới lo.
// croner.previousRuns tìm mốc chặt trước tham chiếu đã cắt phần ms; cộng thêm 1 giây vào `now` đã cắt ms để mốc đúng
// bằng `now` được tính.
// Ở mốc nằm trong giờ không tồn tại của ngày tiến giờ DST, croner có thể trả mốc đúng bằng tham
// chiếu (muộn hơn `now` một giây), nên lấy hai mốc và chọn mốc đầu tiên không muộn hơn `now`.
// GIỚI HẠN ĐÃ BIẾT (croner 10.0.1): ở giờ lặp của ngày lùi giờ, previousRuns có thể trả mốc của NGÀY TRƯỚC cho lịch có
// phút khác 0, trong khi nextRun đúng (ví dụ `30 1 * * *` America/New_York lúc 2026-11-01T06:00:54Z, `30 2 * * *`
// Europe/Stockholm lúc 2026-10-25T01:05Z): khi đó chạy bù có thể chạy một mốc đã chạy rồi hoặc bỏ sót mốc thật, nhiều
// nhất một lần mỗi năm cho một cửa sổ khoảng một giờ. Chỉ lịch phút 0 (như `0 2 * * *`) và lịch dưới một ngày (tính theo UTC) được
// bảo đảm và có test; job có lịch giờ cố định với phút khác 0 trong múi giờ có DST phải xem giới hạn này. Lịch không có mốc nào trong quá khứ thì trả null.
// Một số lịch hợp lệ mà croner không tính lùi được (ví dụ `0 0 29 2 *`) làm croner ném lỗi: để lỗi đó nổi lên, người gọi log và bỏ qua job thay vì chạy bù sai mốc.
function previousMark(schedule, companyTimezone, now) {
    const cron = new croner_1.Cron(schedule, { timezone: (0, job_registry_1.scheduleTimezone)(schedule, companyTimezone) });
    const wholeSecond = Math.floor(now.getTime() / 1000) * 1000;
    const candidates = cron.previousRuns(2, new Date(wholeSecond + 1000));
    return candidates.find((mark) => mark.getTime() <= now.getTime()) ?? null;
}
