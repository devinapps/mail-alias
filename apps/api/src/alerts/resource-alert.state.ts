import type { AlertContent } from './alert-sender';
import type { ResourceAlertRepository } from './resource-alert.repository';

export type ResourceMetric = 'cpu' | 'memory';

// SPEC-4/R-24: trên 70 % (đúng 70 không tính), 5 lần đo liên tiếp mở, 5 lần đo không trên 70 đóng.
const THRESHOLD = 70;
export const STREAK_LENGTH = 5;
const MINUTE_MS = 60_000;

const METRIC_LABEL: Record<ResourceMetric, string> = { cpu: 'CPU', memory: 'Bộ nhớ' };

export interface Streaks {
  above: number;
  below: number;
}

// DSN-1/RZ-100: bước của máy đếm cho một lần đo. `previous` null là lần đo đầu tiên của chỉ số; value null là lượt không đọc được số liệu.
export function nextStreaks(
  previous: (Streaks & { lastMeasuredAt: Date }) | null,
  at: Date,
  value: number | null,
  incidentOpen: boolean,
): Streaks {
  // SPEC-4/R-24: mốc phút trống so với last_measured_at là lần đo thiếu, làm đứt cả hai chuỗi.
  const gap = previous !== null && at.getTime() - previous.lastMeasuredAt.getTime() > MINUTE_MS;
  const base: Streaks = previous === null || gap ? { above: 0, below: 0 } : { above: previous.above, below: previous.below };
  if (value === null) return { above: 0, below: 0 };
  // SPEC-4/R-24: trên 70 tăng above_streak, đặt below_streak 0.
  if (value > THRESHOLD) return { above: base.above + 1, below: 0 };
  // SPEC-4/R-24: không trên 70 đặt above_streak 0; tăng below_streak chỉ khi có sự cố mở.
  return { above: 0, below: incidentOpen ? base.below + 1 : 0 };
}

export interface ResourceAlertSender {
  send(content: AlertContent): Promise<boolean>;
}

// DSN-1/RZ-100: một lần đo của một chỉ số; mở hoặc đóng sự cố (môi trường, chỉ số) trong giao dịch của repository, rồi gửi thư bắt đầu hay thư hết.
export class ResourceAlertCounter {
  constructor(
    private readonly repository: ResourceAlertRepository,
    private readonly environment: string,
    private readonly sender?: ResourceAlertSender,
  ) {}

  async measure(metric: ResourceMetric, at: Date, value: number | null): Promise<void> {
    const event = await this.repository.record(this.environment, metric, at, value);
    if (!event || !this.sender) return;
    const label = METRIC_LABEL[metric];
    const phase = event.kind === 'opened' ? 'bắt đầu' : 'đã hết';
    // SPEC-4/R-24: tiêu đề nêu tên chỉ số và tên môi trường.
    await this.sender.send({
      subject: `Cảnh báo tài nguyên ${label} trên 70 % ở ${this.environment}: ${phase}`,
      text: `${label} ở môi trường ${this.environment}, chuỗi bắt đầu lúc ${event.startedAt.toISOString()}: ${phase}.`,
    });
  }
}
