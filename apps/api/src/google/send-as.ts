import type { GmailSendAsClient, GmailSendAsInput } from './gmail.client';
import type { GmailMailboxRef, GmailSendAs } from './gmail-mail.types';
import { googleErrorInfo, type ReadBackDeps } from './read-back';

// PLAN-3/TK-07, DSN-1/RZ-27 (SPEC-2/R-06): đăng ký send-as chỉ thử lại lỗi "sendAsEmail is not a valid user or group" (group chưa lan
// truyền tới Gmail) với back-off 0; 1,5; 3; 5 giây, tức tối đa 4 lần thử; lỗi khác (thiếu quyền, xung đột, ...) báo ngay ở lần đầu.
// Chờ đi qua đồng hồ tiêm vào. Hết lịch mà vẫn lỗi câu đó thì ném lại lỗi cuối của Google.
export const SEND_AS_BACKOFF_MS: readonly number[] = [0, 1_500, 3_000, 5_000];
const RETRYABLE_SENTENCE = 'sendAsEmail is not a valid user or group';

function isNotValidUserOrGroup(error: unknown): boolean {
  return googleErrorInfo(error)?.detail?.toLowerCase().includes(RETRYABLE_SENTENCE.toLowerCase()) === true;
}

export async function createSendAsWithRetry(
  client: Pick<GmailSendAsClient, 'createSendAs'>,
  ref: GmailMailboxRef,
  input: GmailSendAsInput,
  deps: ReadBackDeps,
): Promise<GmailSendAs> {
  for (let attempt = 0; ; attempt += 1) {
    const wait = SEND_AS_BACKOFF_MS[attempt] ?? 0;
    if (wait > 0) await deps.clock.sleep(wait);
    try {
      return await client.createSendAs(ref, input);
    } catch (error) {
      if (!isNotValidUserOrGroup(error) || attempt + 1 >= SEND_AS_BACKOFF_MS.length) throw error;
    }
  }
}
