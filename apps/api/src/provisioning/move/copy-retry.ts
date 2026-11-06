import type { ReadBackClock } from '../../google/read-back';
import type { CopyPort, CopyRequest, CopyResult } from './copy.port';

// DSN-1/RZ-40 chỉ nêu "chép mail/lịch/file có tự thử lại", không chốt số lần và khoảng chờ (spec gap, chờ DSN). Tạm dùng một lần thử lại
// (SPEC-2/AC-152: "lần đầu và lần tự thử lại") sau 30 giây.
export const COPY_RETRY_ATTEMPTS = 1;
export const COPY_RETRY_DELAY_MS = 30_000;

// SPEC-2/R-19: chép lỗi sau khi hub đích đã giữ địa chỉ thì tự thử lại phần chép lỗi; còn lỗi thì trả từng phần chưa chép.
// Cổng chép chép lại được (phần đã có ở hub đích không chép trùng), nên lần thử lại gọi lại cổng và lấy phần còn thiếu của lần cuối.
export async function copyWithRetry(port: CopyPort, request: CopyRequest, clock: ReadBackClock): Promise<CopyResult> {
  let result = await port.copy(request);
  for (let attempt = 0; attempt < COPY_RETRY_ATTEMPTS && result.uncopied.length > 0; attempt += 1) {
    await clock.sleep(COPY_RETRY_DELAY_MS);
    result = await port.copy(request);
  }
  return result;
}
