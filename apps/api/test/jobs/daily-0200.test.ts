import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import type { DelegationCheckResult, DelegationCheckService } from '../../src/health/delegation-check.service';
import type { HubReachabilityService } from '../../src/health/hub-reachability.service';
import { type JobRunLookup, withCatchUp } from '../../src/jobs/catch-up';
import { DelegationHealthJob } from '../../src/jobs/delegation-health.job';
import { type Clock, type JobRunRecorder, JobRegistry, JobScheduler } from '../../src/jobs/job-registry';
import { ReconciliationJob } from '../../src/jobs/reconciliation.job';
import type { ReconciliationService } from '../../src/provisioning/reconciliation.service';

const HO_CHI_MINH = 'Asia/Ho_Chi_Minh';
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

// Đồng hồ giả lập: không sleep thật, không phụ thuộc giờ máy.
class FakeClock implements Clock {
  private current: number;
  private timers: { at: number; callback: () => void }[] = [];
  constructor(iso: string) {
    this.current = Date.parse(iso);
  }
  now(): Date {
    return new Date(this.current);
  }
  setTimer(callback: () => void, delayMs: number): () => void {
    const timer = { at: this.current + delayMs, callback };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((candidate) => candidate !== timer);
    };
  }
  async advanceTo(iso: string): Promise<void> {
    const target = Date.parse(iso);
    for (;;) {
      const due = this.timers.filter((timer) => timer.at <= target).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((timer) => timer !== due);
      this.current = Math.max(this.current, due.at);
      due.callback();
      await settle();
    }
    this.current = target;
    await settle();
  }
}

class MemoryRuns implements JobRunRecorder, JobRunLookup {
  rows: { job: string; scheduledFor: string }[] = [];
  async record(job: string, scheduledFor: Date): Promise<void> {
    this.rows.push({ job, scheduledFor: scheduledFor.toISOString() });
  }
  async has(job: string, scheduledFor: Date): Promise<boolean> {
    return this.rows.some((row) => row.job === job && row.scheduledFor === scheduledFor.toISOString());
  }
}

const DIRECTORY_FAIL = { subject: 'directory_admin', scope: 'x', ok: false, explanation: 'x' } as unknown as DelegationCheckResult;

function build(start: string, options: { available?: boolean } = {}) {
  const reconcile = vi.fn<(trigger: 'manual' | 'daily') => Promise<string>>().mockResolvedValue('run-1');
  const results = [DIRECTORY_FAIL];
  const check = vi.fn().mockResolvedValue({ results });
  const apply = vi.fn().mockResolvedValue([]);
  const delegation = { available: options.available ?? true, run: check } as unknown as DelegationCheckService;
  const reachability = { applyDelegationResults: apply } as unknown as HubReachabilityService;
  const clock = new FakeClock(start);
  const runs = new MemoryRuns();
  const registry = new JobRegistry();
  registry.register(new ReconciliationJob({ run: reconcile } as unknown as ReconciliationService));
  registry.register(new DelegationHealthJob(delegation, reachability));
  const logger = createLogger({ stream: { write: () => undefined } });
  const scheduler = new JobScheduler({ registry, runs, timezone: HO_CHI_MINH, logger, clock });
  const runtime = withCatchUp(scheduler, { registry, lookup: runs, logger, clock });
  return { clock, runs, runtime, reconcile, check, apply, results };
}

describe('SPEC-2/AC-110: đối soát và health check hằng ngày chạy lúc 02:00 giờ công ty', () => {
  it('SPEC-2/AC-110: tới 02:00 giờ công ty (19:00Z) thì đối soát daily và health check cùng chạy, đúng một lần, trước đó thì chưa', async () => {
    // Khởi động 01:59:30 giờ công ty = 18:59:30Z; mốc gần nhất (02:00 hôm trước) đã có job_run nên không chạy bù.
    const ctx = build('2026-03-09T18:59:30Z');
    ctx.runs.rows.push(
      { job: 'reconciliation', scheduledFor: '2026-03-08T19:00:00.000Z' },
      { job: 'delegation-health', scheduledFor: '2026-03-08T19:00:00.000Z' },
    );
    ctx.runtime.start();
    await ctx.runtime.whenCaughtUp();

    await ctx.clock.advanceTo('2026-03-09T18:59:59Z');
    expect(ctx.reconcile).not.toHaveBeenCalled();
    expect(ctx.check).not.toHaveBeenCalled();

    await ctx.clock.advanceTo('2026-03-09T19:00:01Z');
    expect(ctx.reconcile).toHaveBeenCalledTimes(1);
    expect(ctx.reconcile).toHaveBeenCalledWith('daily');
    expect(ctx.check).toHaveBeenCalledTimes(1);
    expect(ctx.runs.rows.slice(2).map((row) => row.job).sort()).toEqual(['delegation-health', 'reconciliation']);
    expect(ctx.runs.rows.slice(2).every((row) => row.scheduledFor === '2026-03-09T19:00:00.000Z')).toBe(true);

    await ctx.clock.advanceTo('2026-03-10T18:59:00Z');
    expect(ctx.reconcile).toHaveBeenCalledTimes(1);
    await ctx.clock.advanceTo('2026-03-10T19:00:01Z');
    expect(ctx.reconcile).toHaveBeenCalledTimes(2);
    await ctx.runtime.stop(1000);
  });

  it('SPEC-2/AC-110: lượt 02:00 bị lỡ (worker tắt lúc đó) được chạy bù đúng một lần lúc khởi động, lượt đã có job_run thì không', async () => {
    // Khởi động 09:00 giờ công ty = 02:00Z; mốc lỡ là 02:00 cùng ngày = 2026-03-09T19:00:00Z.
    const ctx = build('2026-03-10T02:00:00Z');
    ctx.runtime.start();
    await ctx.runtime.whenCaughtUp();
    await settle();
    expect(ctx.reconcile).toHaveBeenCalledTimes(1);
    expect(ctx.reconcile).toHaveBeenCalledWith('daily');
    expect(ctx.check).toHaveBeenCalledTimes(1);
    expect(ctx.runs.rows.every((row) => row.scheduledFor === '2026-03-09T19:00:00.000Z')).toBe(true);
    await ctx.runtime.stop(1000);

    // Khởi động lại khi mốc đã có job_run: không chạy bù nữa.
    const again = build('2026-03-10T03:00:00Z');
    again.runs.rows.push(...ctx.runs.rows);
    again.runtime.start();
    await again.runtime.whenCaughtUp();
    await settle();
    expect(again.reconcile).not.toHaveBeenCalled();
    expect(again.check).not.toHaveBeenCalled();
    await again.runtime.stop(1000);
  });

  it('SPEC-2/AC-110: health check hằng ngày ghi dấu hub không truy cập được bằng applyDelegationResults nguồn auto', async () => {
    const ctx = build('2026-03-10T02:00:00Z');
    ctx.runtime.start();
    await ctx.runtime.whenCaughtUp();
    await settle();
    expect(ctx.apply).toHaveBeenCalledTimes(1);
    expect(ctx.apply).toHaveBeenCalledWith('auto', ctx.results);
    await ctx.runtime.stop(1000);
  });

  it('SPEC-2/AC-110: Google chưa nối thì health check không chạy và không ghi job_run (lượt lỡ còn được chạy bù sau khi nối)', async () => {
    const ctx = build('2026-03-10T02:00:00Z', { available: false });
    ctx.runtime.start();
    await ctx.runtime.whenCaughtUp();
    await settle();
    expect(ctx.check).not.toHaveBeenCalled();
    expect(ctx.apply).not.toHaveBeenCalled();
    expect(ctx.runs.rows.map((row) => row.job)).toEqual(['reconciliation']);
    await ctx.runtime.stop(1000);
  });
});
