import { apiFetch } from '../api/client';

// Chuỗi giao diện của đồng bộ lời mời (SPEC-8/R-19).
export const syncStrings = {
  refresh: 'Làm mới',
  spamPrompt: 'Có lời mời bị xếp vào Spam, hãy xem thư mục Spam.',
  indexLag: 'Lời mời vừa tới có thể vài phút sau mới hiện.',
  failed: 'Chưa đồng bộ được lời mời. Hãy bấm Làm mới.',
} as const;

// DSN-2/API-09: tóm tắt một lượt đồng bộ (fixtures/calendar-sync.response.json).
export interface SyncSummary {
  syncedAt: string;
  created: number;
  updatedAnswers: number;
  cancelled: number;
  failed: number;
  fromSpam: number;
  indexLagNote: boolean;
}

// SPEC-8/R-19, DSN-2/RZ-19: giữ tối đa một lời gọi đang chạy; kích hoạt trong lúc chạy dùng chung lời gọi đó.
export function singleFlight<T>(run: () => Promise<T>): () => Promise<T> {
  let inFlight: Promise<T> | null = null;
  return () => {
    inFlight ??= run().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}

// DSN-2/API-09. Trả null khi server báo 409 (lượt của alias đang chạy): web bỏ qua (DSN-2/RZ-19).
export async function postSync(): Promise<SyncSummary | null> {
  const response = await apiFetch('/api/calendar/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (response.status === 409) return null;
  if (!response.ok) throw new Error(`Calendar sync trả ${response.status}`);
  const body = (await response.json()) as Partial<SyncSummary> | null;
  if (typeof body?.syncedAt !== 'string') throw new Error('Phản hồi đồng bộ sai hình dạng');
  return body as SyncSummary;
}

// SPEC-8/R-19, SPEC-8/R-09: "Đã đồng bộ HH:mm" theo múi giờ công ty, kèm các bộ đếm.
export function summaryLine(summary: SyncSummary, timeZone: string): string {
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(summary.syncedAt));
  return `Đã đồng bộ ${time}: ${summary.created} mới, ${summary.updatedAnswers} câu trả lời cập nhật, ${summary.cancelled} đã hủy, ${summary.failed} lỗi, ${summary.fromSpam} từ Spam`;
}
