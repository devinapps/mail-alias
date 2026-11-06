import { GmailApiError } from './gmail-mail.client';
import { GoogleApiError } from './google-errors';

// PLAN-3/TK-07, DSN-1/RZ-27 (SPEC-2/R-06): một bước cấp phát chỉ tính là xong khi đọc lại từ Google thấy có hiệu lực, trong tối đa 10 phút
// tính từ lần gọi đầu của bước (đúng 10 phút 0 giây vẫn đạt). Mọi chờ đợi đi qua đồng hồ tiêm vào (ReadBackClock), không có timer thật trong
// logic, để test chạy bằng đồng hồ giả lập. Hàm không giữ và không ghi log token hay thân phản hồi của Google.
export const READ_BACK_LIMIT_MS = 600_000;
// Lịch đọc lại: lần đầu đọc ngay, rồi chờ 1 giây, gấp đôi mỗi lần, tối đa 30 giây; lần đọc cuối rơi đúng vào hạn.
const POLL_START_MS = 1_000;
const POLL_MAX_MS = 30_000;

export interface ReadBackClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

// Đồng hồ thật cho môi trường chạy; test tiêm đồng hồ giả lập thay thế.
export const systemClock: ReadBackClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

// Hạn 10 phút đã hết mà đọc lại vẫn chưa thấy hiệu lực: nêu tên bước (SPEC-2/AC-64).
export class ReadBackTimeoutError extends Error {
  constructor(readonly step: string) {
    super(`Bước "${step}" không có hiệu lực trên Google sau ${READ_BACK_LIMIT_MS / 1000} giây đọc lại`);
    this.name = 'ReadBackTimeoutError';
  }
}

// Google trả xung đột mà bên đang giữ địa chỉ không phải hub dự định (hoặc không tra ra bên giữ): thất bại ngay, nêu bên giữ
// (SPEC-2/AC-17, AC-139). `holder` là nhãn bên giữ do cổng tra trả về (tên hub...), không phải thông tin nhạy cảm.
export class ConflictHolderError extends Error {
  constructor(
    readonly step: string,
    readonly holder?: string,
  ) {
    super(holder === undefined ? `Bước "${step}" xung đột: không xác định được bên đang giữ địa chỉ` : `Bước "${step}" xung đột: địa chỉ đang do ${holder} giữ`);
    this.name = 'ConflictHolderError';
  }
}

// Xung đột 409 không bao giờ tự nó là thành công: app tra bên giữ và chỉ nhận khi đúng bên dự định.
export interface ConflictPolicy {
  intendedHolder: string;
  // Cổng tra bên giữ địa chỉ do bước gọi cung cấp; trả nhãn bên giữ, hoặc undefined khi không tra ra.
  lookupHolder(): Promise<string | undefined>;
}

export interface ReadBackStep {
  // Tên bước, nêu trong lỗi.
  name: string;
  // Lệnh ghi (tùy chọn): lỗi 409 của nó đi theo `conflict`; lỗi khác báo ngay.
  write?: () => Promise<unknown>;
  // Đọc lại: true khi đã có hiệu lực. Lỗi 404 (chưa thấy) tính là false; lỗi khác báo ngay.
  read: () => Promise<boolean>;
  conflict?: ConflictPolicy;
}

export interface ReadBackDeps {
  clock: ReadBackClock;
}

export interface GoogleErrorInfo {
  status: number;
  reason: string;
  detail?: string;
}

// Hai lớp lỗi cùng mang (status, reason): GoogleApiError (Directory, Groups Settings, send-as) và GmailApiError của GmailMailClient (PLAN-4,
// không có `detail`). Nhận cả hai ở đây thay vì chuẩn hóa trong google-errors.ts (ngoài Files của TK-07).
export function googleErrorInfo(error: unknown): GoogleErrorInfo | undefined {
  if (error instanceof GoogleApiError) return { status: error.status, reason: error.reason, ...(error.detail === undefined ? {} : { detail: error.detail }) };
  if (error instanceof GmailApiError) return { status: error.status, reason: error.reason };
  return undefined;
}

const hasStatus = (error: unknown, status: number): boolean => googleErrorInfo(error)?.status === status;

// confirmWithReadBack(step, first_call_at): chạy lệnh ghi (nếu có), rồi đọc lại tới khi có hiệu lực hoặc tới first_call_at + 600 s.
// `firstCallAt` là mốc (ms của đồng hồ tiêm vào) của lời gọi đầu tiên của bước, giữ nguyên qua các lần chạy lại.
export async function confirmWithReadBack(step: ReadBackStep, firstCallAt: number, deps: ReadBackDeps): Promise<void> {
  if (step.write) {
    try {
      await step.write();
    } catch (error) {
      if (!hasStatus(error, 409) || !step.conflict) throw error;
      // SPEC-2/R-06: xung đột chỉ được nhận khi đúng hub dự định đang giữ; còn lại thất bại ngay nêu bên giữ.
      const holder = await step.conflict.lookupHolder();
      if (holder !== undefined && holder === step.conflict.intendedHolder) return;
      throw new ConflictHolderError(step.name, holder);
    }
  }

  const deadline = firstCallAt + READ_BACK_LIMIT_MS;
  let delay = POLL_START_MS;
  for (;;) {
    if (await readOnce(step)) return;
    // SPEC-2/R-06: đúng hạn vẫn đạt (lần đọc cuối rơi đúng vào hạn), quá hạn thì báo lỗi nêu tên bước.
    const remaining = deadline - deps.clock.now();
    if (remaining <= 0) throw new ReadBackTimeoutError(step.name);
    await deps.clock.sleep(Math.min(delay, remaining));
    delay = Math.min(delay * 2, POLL_MAX_MS);
  }
}

// PLAN-3/TK-40, DSN-1/RZ-27 (SPEC-2/R-06): thử lại một lệnh với back-off theo cùng lịch đọc lại, tới first_call_at + 600 s (đúng hạn vẫn thử).
// `attempt` trả true khi cần thử lại; hàm dừng khi `attempt` trả false hoặc khi hết hạn.
export async function retryWithBackoff(attempt: () => Promise<boolean>, firstCallAt: number, deps: ReadBackDeps): Promise<void> {
  const deadline = firstCallAt + READ_BACK_LIMIT_MS;
  let delay = POLL_START_MS;
  for (;;) {
    if (!(await attempt())) return;
    const remaining = deadline - deps.clock.now();
    if (remaining <= 0) return;
    await deps.clock.sleep(Math.min(delay, remaining));
    delay = Math.min(delay * 2, POLL_MAX_MS);
  }
}

async function readOnce(step: ReadBackStep): Promise<boolean> {
  try {
    return await step.read();
  } catch (error) {
    if (hasStatus(error, 404)) return false;
    throw error;
  }
}
