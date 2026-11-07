import { GmailApiError } from '../google/gmail-mail.client';

export type Sleep = (ms: number) => Promise<void>;

export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BASE_MS = 1000;
const MAX_RETRIES = 6;

// SPEC-3/R-27, DSN-1/RZ-71: Google giới hạn tần suất (429, hoặc reason rateLimitExceeded/userRateLimitExceeded) thì lùi theo cấp số nhân
// (1 s, 2 s, 4 s, ...; Retry-After lớn hơn thì theo nó) rồi thử lại. Lỗi khác ném ra ngay; hết lượt thử thì ném lỗi cuối.
export function isRateLimited(error: unknown): error is GmailApiError {
  return error instanceof GmailApiError && (error.status === 429 || error.reason === 'rateLimitExceeded' || error.reason === 'userRateLimitExceeded');
}

export async function withBackoff<T>(fn: () => Promise<T>, options: { sleep?: Sleep; retries?: number } = {}): Promise<T> {
  const sleep = options.sleep ?? realSleep;
  const retries = options.retries ?? MAX_RETRIES;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (!isRateLimited(error) || attempt >= retries) throw error;
      await sleep(Math.max(BASE_MS * 2 ** attempt, (error.retryAfterSeconds ?? 0) * 1000));
    }
  }
}
