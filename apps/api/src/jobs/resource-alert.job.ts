import type { HostMetrics } from '../alerts/host-metrics';
import type { ResourceAlertCounter } from '../alerts/resource-alert.state';
import type { JobContext, JobDefinition } from './job-registry';

// SPEC-4/R-24, DSN-1/RZ-100: mỗi phút đo CPU và bộ nhớ của máy chủ môi trường này, đưa vào bộ đếm chuỗi; mốc đo là mốc lịch của lượt.
export class ResourceAlertJob implements JobDefinition {
  readonly name = 'resource-alert';
  readonly schedule = '* * * * *';
  // DSN-1/DEC-19: lượt lỡ không chạy bù; mốc phút trống là lần đo thiếu, làm đứt chuỗi.
  readonly catchUp = false;

  constructor(
    private readonly counter: ResourceAlertCounter,
    private readonly metrics: HostMetrics,
  ) {}

  async run(context: JobContext): Promise<void> {
    // DSN-1/RZ-100: không đọc được số liệu thì đo null.
    const [cpu, memory] = await Promise.all([this.metrics.cpu().catch(() => null), this.metrics.memory().catch(() => null)]);
    await this.counter.measure('cpu', context.scheduledFor, cpu);
    await this.counter.measure('memory', context.scheduledFor, memory);
  }
}
