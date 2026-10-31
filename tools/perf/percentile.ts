// PLAN-4/TK-21, DSN-1/DEC-18, DSN-1/RZ-74: bộ tính p95 cho phép đo SPEC-3/N-01 (mở Inbox) và SPEC-3/N-02 (mở thư) ở staging.

// SPEC-3/N-01: p95 mở danh sách Inbox ≤ 1,5 s.
export const INBOX_P95_LIMIT_MS = 1500;
// SPEC-3/N-02: p95 mở một thư ≤ 1 s.
export const OPEN_MESSAGE_P95_LIMIT_MS = 1000;
// SPEC-3/AC-118: đo 500 lần mỗi loại.
export const REQUIRED_SAMPLES = 500;

export class MailPerfError extends Error {
  override readonly name = 'MailPerfError';
}

// Nearest-rank: mẫu thứ ceil(p * n / 100) sau khi sắp xếp tăng dần; trả một mẫu có thật, không nội suy. Nhân trước khi chia để không dính sai số dấu phẩy động của p / 100.
export function percentile(samples: readonly number[], p: number): number {
  if (!(p > 0 && p <= 100)) throw new MailPerfError(`Phân vị phải nằm trong (0, 100], nhận ${p}`);
  if (samples.length === 0) throw new MailPerfError('Không có mẫu nào để tính phân vị');
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.ceil((p * sorted.length) / 100);
  return sorted[rank - 1]!;
}

export interface MailPerfSamples {
  // Mili giây từ lúc bấm tới khi danh sách Inbox hiện trên trình duyệt.
  inboxMs: readonly number[];
  // Mili giây từ lúc bấm tới khi một thư hiện trên trình duyệt.
  openMessageMs: readonly number[];
}

export interface MailPerfMeasure {
  p95: number;
  limitMs: number;
  ok: boolean;
}

export interface MailPerfResult {
  ok: boolean;
  inbox: MailPerfMeasure;
  openMessage: MailPerfMeasure;
}

function measure(label: string, samples: readonly number[], limitMs: number): MailPerfMeasure {
  if (samples.length < REQUIRED_SAMPLES) {
    throw new MailPerfError(`${label}: có ${samples.length} mẫu, SPEC-3/AC-118 cần ${REQUIRED_SAMPLES} mẫu`);
  }
  const p95 = percentile(samples, 95);
  // SPEC-3/AC-118: "≤", nên đúng bằng mức vẫn đạt.
  return { p95, limitMs, ok: p95 <= limitMs };
}

export function checkMailPerf(input: MailPerfSamples): MailPerfResult {
  const inbox = measure('Mở Inbox', input.inboxMs, INBOX_P95_LIMIT_MS);
  const openMessage = measure('Mở thư', input.openMessageMs, OPEN_MESSAGE_P95_LIMIT_MS);
  return { ok: inbox.ok && openMessage.ok, inbox, openMessage };
}

// Báo lỗi (nêu từng mức không đạt) để spec staging đỏ; DSN-1/DEC-18: mức nào không đạt thì hỏi lại owner.
export function assertMailPerf(input: MailPerfSamples): MailPerfResult {
  const result = checkMailPerf(input);
  const failures: string[] = [];
  if (!result.inbox.ok) failures.push(`p95 mở Inbox ${result.inbox.p95} ms lớn hơn ${result.inbox.limitMs} ms (SPEC-3/N-01)`);
  if (!result.openMessage.ok) failures.push(`p95 mở thư ${result.openMessage.p95} ms lớn hơn ${result.openMessage.limitMs} ms (SPEC-3/N-02)`);
  if (failures.length > 0) throw new MailPerfError(failures.join('\n'));
  return result;
}
