import 'reflect-metadata';
import { EventEmitter } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { createPool } from '../../src/db/pool';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import {
  type Clock,
  type JobContext,
  type JobDefinition,
  JobRegistry,
  JobScheduler,
  type JobRunRecorder,
  nextMark,
  scheduleTimezone,
} from '../../src/jobs/job-registry';
import { JobRunRepository } from '../../src/jobs/job-run.repository';
import { JobsModule } from '../../src/jobs/jobs.module';
import { EXIT_FAILURE, EXIT_OK, EXIT_USAGE, type WorkerCommand, workerCommands } from '../../src/jobs/commands';
import { runWorker, type WorkerRuntime } from '../../src/worker';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse('2026-03-10T00:00:00Z');
const HO_CHI_MINH = 'Asia/Ho_Chi_Minh';

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

// Đồng hồ giả lập: không sleep thật, không phụ thuộc giờ máy. `late` đặt giờ tới đích rồi mới bắn timer đến hạn,
// mô phỏng timer chạy trễ so với mốc lịch.
class FakeClock implements Clock {
  private current: number;
  // Delay lớn nhất từng được xin; setTimeout thật của Node đổi delay > 2^31 - 1 ms thành 1 ms.
  maxDelayRequested = 0;
  private timers: { at: number; callback: () => void }[] = [];

  constructor(start: number) {
    this.current = start;
  }

  now(): Date {
    return new Date(this.current);
  }

  setTimer(callback: () => void, delayMs: number): () => void {
    this.maxDelayRequested = Math.max(this.maxDelayRequested, delayMs);
    const timer = { at: this.current + delayMs, callback };
    this.timers.push(timer);
    return () => {
      this.timers = this.timers.filter((candidate) => candidate !== timer);
    };
  }

  get pendingTimers(): number {
    return this.timers.length;
  }

  async advance(ms: number, { late = false }: { late?: boolean } = {}): Promise<void> {
    const target = this.current + ms;
    if (late) this.current = target;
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

class MemoryRuns implements JobRunRecorder {
  rows: { job: string; scheduledFor: string }[] = [];
  failWith: Error | undefined;

  async record(job: string, scheduledFor: Date): Promise<void> {
    if (this.failWith) throw this.failWith;
    this.rows.push({ job, scheduledFor: scheduledFor.toISOString() });
  }
}

function logCapture() {
  const lines: string[] = [];
  const logger = createLogger({ stream: { write: (chunk: string) => void lines.push(chunk) } });
  return { logger, text: () => lines.join('') };
}

function job(overrides: Partial<JobDefinition> & { name: string }): JobDefinition {
  return { schedule: '*/10 * * * *', catchUp: false, run: async () => undefined, ...overrides };
}

function build(jobs: JobDefinition[], options: { start?: number; timezone?: string; runs?: JobRunRecorder } = {}) {
  const clock = new FakeClock(options.start ?? START);
  const runs = options.runs ?? new MemoryRuns();
  const registry = new JobRegistry();
  for (const definition of jobs) registry.register(definition);
  const log = logCapture();
  const scheduler = new JobScheduler({
    registry,
    runs,
    timezone: options.timezone ?? 'UTC',
    logger: log.logger,
    clock,
  });
  return { clock, runs: runs as MemoryRuns, registry, scheduler, log };
}

describe('CMP-13: registry job', () => {
  it('CMP-13: đăng ký job với name, schedule, catchUp, run và liệt kê lại', () => {
    const registry = new JobRegistry();
    const a = job({ name: 'resource-alert', schedule: '* * * * *', catchUp: false });
    const b = job({ name: 'health-check', schedule: '*/15 * * * *', catchUp: true });
    registry.register(a);
    registry.register(b);
    expect(registry.list()).toEqual([a, b]);
  });

  it('CMP-13: từ chối tên trùng', () => {
    const registry = new JobRegistry();
    registry.register(job({ name: 'health-check' }));
    expect(() => registry.register(job({ name: 'health-check' }))).toThrow(/health-check/);
  });

  it.each(['', 'Health Check', 'a'.repeat(65), 'x;drop'])('CMP-13: từ chối tên job không hợp lệ %j', (name) => {
    expect(() => new JobRegistry().register(job({ name }))).toThrow();
  });

  it.each(['not a cron', '* * * *', '0 0 2 * * *', '@daily', '61 * * * *', ''])(
    'CMP-13: từ chối lịch không phải cron 5 trường hợp lệ %j',
    (schedule) => {
      expect(() => new JobRegistry().register(job({ name: 'x', schedule }))).toThrow();
    },
  );

  it('CMP-13: từ chối catchUp không phải boolean và run không phải hàm', () => {
    const registry = new JobRegistry();
    expect(() => registry.register(job({ name: 'x', catchUp: 'yes' as unknown as boolean }))).toThrow();
    expect(() => registry.register(job({ name: 'y', run: undefined as unknown as JobDefinition['run'] }))).toThrow();
  });
});

describe('CMP-13: nextMark', () => {
  it('CMP-13: mốc kế tiếp là mốc chặt sau thời điểm đưa vào', () => {
    const at = (iso: string) => nextMark('*/10 * * * *', 'UTC', new Date(iso)).toISOString();
    expect(at('2026-03-10T00:00:00Z')).toBe('2026-03-10T00:10:00.000Z');
    expect(at('2026-03-10T00:09:59.999Z')).toBe('2026-03-10T00:10:00.000Z');
  });

  it('CMP-13: 02:00 hằng ngày tính theo múi giờ công ty, khác UTC', () => {
    const daily = (zone: string, iso: string) => nextMark('0 2 * * *', zone, new Date(iso)).toISOString();
    expect(daily(HO_CHI_MINH, '2026-03-10T00:00:00Z')).toBe('2026-03-10T19:00:00.000Z');
    expect(daily('America/New_York', '2026-01-15T00:00:00Z')).toBe('2026-01-15T07:00:00.000Z');
    expect(daily('UTC', '2026-03-10T00:00:00Z')).toBe('2026-03-10T02:00:00.000Z');
  });
});

describe('CMP-13: scheduler', () => {
  it('CMP-13: chạy job mỗi 10 phút đúng mốc lịch và ghi mỗi lượt vào job_run', async () => {
    const seen: string[] = [];
    const { clock, runs, scheduler } = build([
      job({
        name: 'orphan-slots',
        schedule: '*/10 * * * *',
        run: async (c) => void seen.push(c.scheduledFor.toISOString()),
      }),
    ]);
    scheduler.start();
    await clock.advance(25 * MINUTE);
    expect(seen).toEqual(['2026-03-10T00:10:00.000Z', '2026-03-10T00:20:00.000Z']);
    expect(runs.rows).toEqual([
      { job: 'orphan-slots', scheduledFor: '2026-03-10T00:10:00.000Z' },
      { job: 'orphan-slots', scheduledFor: '2026-03-10T00:20:00.000Z' },
    ]);
    await scheduler.stop(1_000);
  });

  it('CMP-13: lịch mỗi 1 phút và mỗi 15 phút', async () => {
    const { clock, runs, scheduler } = build([
      job({ name: 'every-minute', schedule: '* * * * *' }),
      job({ name: 'every-15', schedule: '*/15 * * * *' }),
    ]);
    scheduler.start();
    await clock.advance(30 * MINUTE);
    expect(runs.rows.filter((row) => row.job === 'every-minute')).toHaveLength(30);
    expect(runs.rows.filter((row) => row.job === 'every-15').map((row) => row.scheduledFor)).toEqual([
      '2026-03-10T00:15:00.000Z',
      '2026-03-10T00:30:00.000Z',
    ]);
    await scheduler.stop(1_000);
  });

  it('CMP-13: scheduled_for là mốc lịch, không phải giờ chạy thực khi timer trễ', async () => {
    const started: string[] = [];
    const { clock, runs, scheduler } = build([
      job({
        name: 'late',
        schedule: '* * * * *',
        run: async (c) => void started.push(`${c.scheduledFor.toISOString()}@${clock.now().toISOString()}`),
      }),
    ]);
    scheduler.start();
    await clock.advance(MINUTE + 3_000, { late: true });
    expect(started).toEqual(['2026-03-10T00:01:00.000Z@2026-03-10T00:01:03.000Z']);
    expect(runs.rows).toEqual([{ job: 'late', scheduledFor: '2026-03-10T00:01:00.000Z' }]);
    await scheduler.stop(1_000);
  });

  it('CMP-13: job hằng ngày 02:00 theo múi giờ công ty Asia/Ho_Chi_Minh ghi mốc 19:00 UTC ngày hôm trước', async () => {
    const { clock, runs, scheduler } = build([job({ name: 'reconcile', schedule: '0 2 * * *' })], {
      timezone: HO_CHI_MINH,
    });
    scheduler.start();
    await clock.advance(24 * HOUR);
    expect(runs.rows).toEqual([{ job: 'reconcile', scheduledFor: '2026-03-10T19:00:00.000Z' }]);
    await scheduler.stop(1_000);
  });

  it('CMP-13: job hằng ngày 02:00 ở múi giờ công ty khác (America/New_York) ghi 07:00 UTC', async () => {
    const { clock, runs, scheduler } = build([job({ name: 'reconcile', schedule: '0 2 * * *' })], {
      timezone: 'America/New_York',
      start: Date.parse('2026-01-15T00:00:00Z'),
    });
    scheduler.start();
    await clock.advance(8 * HOUR);
    expect(runs.rows).toEqual([{ job: 'reconcile', scheduledFor: '2026-01-15T07:00:00.000Z' }]);
    await scheduler.stop(1_000);
  });

  it('CMP-13: job ném lỗi thì không ghi job_run, không sập worker, lượt sau vẫn chạy', async () => {
    let calls = 0;
    const { clock, runs, scheduler, log } = build([
      job({
        name: 'flaky',
        run: async () => {
          calls += 1;
          if (calls === 1) throw new Error('boom');
        },
      }),
    ]);
    scheduler.start();
    await clock.advance(25 * MINUTE);
    expect(calls).toBe(2);
    expect(runs.rows).toEqual([{ job: 'flaky', scheduledFor: '2026-03-10T00:20:00.000Z' }]);
    expect(log.text()).toContain('flaky');
    expect(log.text()).toContain('2026-03-10T00:10:00.000Z');
    await scheduler.stop(1_000);
  });

  it('CMP-13: lỗi của job và lỗi ghi job_run không để lộ bí mật vào log', async () => {
    const runs = new MemoryRuns();
    runs.failWith = new Error('connect LEAKMARK-s3cret LEAKMARK-hunter2');
    const { clock, scheduler, log } = build(
      [
        job({ name: 'throws', run: async () => Promise.reject(new Error('LEAKMARK-abc123 LEAKMARK-zzz')) }),
        job({
          name: 'sync-throw',
          run: () => {
            throw new Error('LEAKMARK-hunter2');
          },
        }),
        job({ name: 'records' }),
      ],
      { runs },
    );
    scheduler.start();
    await clock.advance(10 * MINUTE);
    const text = log.text();
    for (const secret of ['hunter2', 's3cret', 'abc123', 'zzz']) expect(text).not.toContain(secret);
    expect(text).toContain('throws');
    expect(text).toContain('sync-throw');
    expect(text).toContain('records');
    await scheduler.stop(1_000);
  });

  it('CMP-13: lỗi ghi job_run được log, scheduler vẫn chạy mốc sau', async () => {
    const runs = new MemoryRuns();
    const { clock, scheduler, log } = build([job({ name: 'a' })], { runs });
    runs.failWith = new Error('db down');
    scheduler.start();
    await clock.advance(10 * MINUTE);
    runs.failWith = undefined;
    await clock.advance(10 * MINUTE);
    expect(runs.rows).toEqual([{ job: 'a', scheduledFor: '2026-03-10T00:20:00.000Z' }]);
    expect(log.text()).toContain('job_run');
    await scheduler.stop(1_000);
  });

  it('CMP-13: job còn đang chạy thì mốc kế tiếp bị bỏ qua và log, xong rồi mốc sau chạy lại', async () => {
    let release: () => void = () => undefined;
    let starts = 0;
    const { clock, runs, scheduler, log } = build([
      job({
        name: 'slow',
        schedule: '* * * * *',
        run: async () => {
          starts += 1;
          if (starts === 1) await new Promise<void>((resolve) => (release = resolve));
        },
      }),
    ]);
    scheduler.start();
    await clock.advance(3 * MINUTE);
    expect(starts).toBe(1);
    expect(runs.rows).toEqual([]);
    expect(log.text()).toContain('2026-03-10T00:02:00.000Z');
    release();
    await settle();
    expect(runs.rows).toEqual([{ job: 'slow', scheduledFor: '2026-03-10T00:01:00.000Z' }]);
    await clock.advance(MINUTE);
    expect(starts).toBe(2);
    expect(runs.rows.at(-1)).toEqual({ job: 'slow', scheduledFor: '2026-03-10T00:04:00.000Z' });
    await scheduler.stop(1_000);
  });

  it('CMP-13: job treo không chặn job khác', async () => {
    const { clock, runs, scheduler } = build([
      job({ name: 'hung', schedule: '* * * * *', run: () => new Promise<void>(() => undefined) }),
      job({ name: 'healthy', schedule: '* * * * *' }),
    ]);
    scheduler.start();
    await clock.advance(3 * MINUTE);
    expect(runs.rows.filter((row) => row.job === 'healthy')).toHaveLength(3);
    expect(runs.rows.filter((row) => row.job === 'hung')).toHaveLength(0);
    const stopping = scheduler.stop(1);
    await settle();
    await clock.advance(1);
    expect((await stopping).running).toEqual(['hung']);
  });

  it('CMP-13: timer trễ cả chu kỳ thì các mốc bị lỡ bị bỏ qua, không chạy dồn', async () => {
    const seen: string[] = [];
    const { clock, scheduler, log } = build([
      job({ name: 'a', schedule: '* * * * *', run: async (c) => void seen.push(c.scheduledFor.toISOString()) }),
    ]);
    scheduler.start();
    await clock.advance(5 * MINUTE + 30_000, { late: true });
    expect(seen).toEqual(['2026-03-10T00:01:00.000Z']);
    expect(log.text()).toContain('"resumeAt":"2026-03-10T00:06:00.000Z"');
    await clock.advance(MINUTE);
    expect(seen.at(-1)).toBe('2026-03-10T00:06:00.000Z');
    await scheduler.stop(1_000);
  });

  it('CMP-13: lịch xa hơn giới hạn của timer vẫn chạy đúng mốc', async () => {
    const { clock, runs, scheduler } = build([job({ name: 'yearly', schedule: '0 0 1 1 *' })]);
    scheduler.start();
    await clock.advance(200 * 24 * HOUR);
    expect(runs.rows).toEqual([]);
    await clock.advance(170 * 24 * HOUR);
    expect(runs.rows).toEqual([{ job: 'yearly', scheduledFor: '2027-01-01T00:00:00.000Z' }]);
    expect(clock.maxDelayRequested).toBeLessThanOrEqual(2 ** 31 - 1);
    await scheduler.stop(1_000);
  });

  it('CMP-13: start hai lần bị từ chối', () => {
    const { scheduler } = build([job({ name: 'a' })]);
    scheduler.start();
    expect(() => scheduler.start()).toThrow();
  });

  it('CMP-13: truyền cho job tên, mốc lịch và logger', async () => {
    let context: JobContext | undefined;
    const { clock, scheduler } = build([job({ name: 'ctx', run: async (c) => void (context = c) })]);
    scheduler.start();
    await clock.advance(10 * MINUTE);
    expect(context?.job).toBe('ctx');
    expect(context?.scheduledFor.toISOString()).toBe('2026-03-10T00:10:00.000Z');
    expect(typeof context?.logger.info).toBe('function');
    await scheduler.stop(1_000);
  });

  it('CMP-13: stop dừng timer, không chạy thêm mốc nào', async () => {
    const { clock, runs, scheduler } = build([job({ name: 'a', schedule: '* * * * *' })]);
    scheduler.start();
    await clock.advance(MINUTE);
    const result = await scheduler.stop(1_000);
    expect(result).toEqual({ timedOut: false, running: [] });
    expect(clock.pendingTimers).toBe(0);
    await clock.advance(10 * MINUTE);
    expect(runs.rows).toHaveLength(1);
  });

  it('CMP-13: stop chờ job đang chạy xong rồi mới trả về, và job đó vẫn được ghi job_run', async () => {
    let finish: () => void = () => undefined;
    const { clock, runs, scheduler } = build([
      job({ name: 'busy', run: () => new Promise<void>((resolve) => (finish = resolve)) }),
    ]);
    scheduler.start();
    await clock.advance(10 * MINUTE);
    let stopped = false;
    const stopping = scheduler.stop(60_000).then((result) => {
      stopped = true;
      return result;
    });
    await settle();
    expect(stopped).toBe(false);
    finish();
    expect(await stopping).toEqual({ timedOut: false, running: [] });
    expect(clock.pendingTimers).toBe(0);
    expect(runs.rows).toEqual([{ job: 'busy', scheduledFor: '2026-03-10T00:10:00.000Z' }]);
  });

  it('CMP-13: stop hết thời hạn chờ thì trả timedOut kèm tên job còn chạy, không ghi job_run', async () => {
    const { clock, runs, scheduler } = build([
      job({ name: 'stuck', run: () => new Promise<void>(() => undefined) }),
      job({ name: 'quick' }),
    ]);
    scheduler.start();
    await clock.advance(10 * MINUTE);
    const stopping = scheduler.stop(5_000);
    await settle();
    await clock.advance(5_000);
    expect(await stopping).toEqual({ timedOut: true, running: ['stuck'] });
    expect(runs.rows).toEqual([{ job: 'quick', scheduledFor: '2026-03-10T00:10:00.000Z' }]);
    expect(clock.pendingTimers).toBe(0);
  });

  it('CMP-13: stop trước khi timer bắn thì không chạy job', async () => {
    const { clock, runs, scheduler } = build([job({ name: 'a', schedule: '* * * * *' })]);
    scheduler.start();
    await scheduler.stop(1_000);
    await clock.advance(5 * MINUTE);
    expect(runs.rows).toEqual([]);
  });
});

describe('CMP-13: múi giờ của lịch và đổi giờ DST', () => {
  const NEW_YORK = 'America/New_York';
  const STOCKHOLM = 'Europe/Stockholm';

  // Chạy một job tới hết `spanMs` và trả mọi mốc lịch job nhận được.
  async function marks(schedule: string, timezone: string, startIso: string, spanMs: number): Promise<string[]> {
    const seen: string[] = [];
    const { clock, scheduler } = build(
      [job({ name: 'probe', schedule, run: async (c) => void seen.push(c.scheduledFor.toISOString()) })],
      { timezone, start: Date.parse(startIso) },
    );
    scheduler.start();
    await clock.advance(spanMs);
    await scheduler.stop(1_000);
    return seen;
  }

  const gaps = (iso: string[]) => iso.slice(1).map((value, i) => Date.parse(value) - Date.parse(iso[i]));

  it.each([
    ['*/15 * * * *', 'UTC'],
    ['* * * * *', 'UTC'],
    ['*/10 * * * *', 'UTC'],
    ['0 * * * *', 'UTC'],
    ['30 */2 * * *', 'UTC'],
    ['0 2 * * *', 'America/New_York'],
    ['*/15 2 * * *', 'America/New_York'],
    ['0 2,14 * * *', 'America/New_York'],
    ['0 1-5 * * *', 'America/New_York'],
    ['0 2 * * 1', 'America/New_York'],
  ])('CMP-13: scheduleTimezone(%j) với múi giờ công ty America/New_York cho %s', (schedule, expected) => {
    expect(scheduleTimezone(schedule, 'America/New_York')).toBe(expected);
  });

  it('CMP-13: scheduleTimezone trả đúng múi giờ công ty được đưa vào, không cố định một múi giờ', () => {
    expect(scheduleTimezone('0 2 * * *', HO_CHI_MINH)).toBe(HO_CHI_MINH);
    expect(scheduleTimezone('*/15 * * * *', HO_CHI_MINH)).toBe('UTC');
  });

  it('CMP-13: */15 ở America/New_York không hở sau khi lùi giờ 2026-11-01 (mọi khoảng đúng 15 phút)', async () => {
    const seen = await marks('*/15 * * * *', NEW_YORK, '2026-11-01T04:00:00Z', 4 * HOUR);
    expect(seen).toHaveLength(16);
    expect(seen[0]).toBe('2026-11-01T04:15:00.000Z');
    expect(new Set(gaps(seen))).toEqual(new Set([15 * MINUTE]));
  });

  it('CMP-13: 0 * * * * ở America/New_York không hở sau khi lùi giờ 2026-11-01 (mỗi giờ một mốc)', async () => {
    const seen = await marks('0 * * * *', NEW_YORK, '2026-11-01T03:00:00Z', 6 * HOUR);
    expect(seen).toHaveLength(6);
    expect(new Set(gaps(seen))).toEqual(new Set([HOUR]));
  });

  it('CMP-13: */15 ở America/New_York không hở và không lặp khi tiến giờ 2026-03-08', async () => {
    const seen = await marks('*/15 * * * *', NEW_YORK, '2026-03-08T06:00:00Z', 4 * HOUR);
    expect(seen).toHaveLength(16);
    expect(new Set(gaps(seen))).toEqual(new Set([15 * MINUTE]));
  });

  it('CMP-13: */15 ở Europe/Stockholm không hở sau khi lùi giờ 2026-10-25', async () => {
    const seen = await marks('*/15 * * * *', STOCKHOLM, '2026-10-24T23:00:00Z', 4 * HOUR);
    expect(seen).toHaveLength(16);
    expect(new Set(gaps(seen))).toEqual(new Set([15 * MINUTE]));
  });

  it('CMP-13: 0 2 * * * ở America/New_York ngày tiến giờ 2026-03-08 chạy đúng một lần (dời sang 03:00)', async () => {
    const seen = await marks('0 2 * * *', NEW_YORK, '2026-03-07T12:00:00Z', 72 * HOUR);
    // 03-08: 02:00 không tồn tại, croner dời sang 03:00 EDT = 07:00Z; 03-09: 02:00 EDT = 06:00Z
    expect(seen).toEqual(['2026-03-08T07:00:00.000Z', '2026-03-09T06:00:00.000Z', '2026-03-10T06:00:00.000Z']);
  });

  it('CMP-13: 0 2 * * * ở America/New_York ngày lùi giờ 2026-11-01 chạy đúng một lần', async () => {
    const seen = await marks('0 2 * * *', NEW_YORK, '2026-10-31T12:00:00Z', 72 * HOUR);
    // 10-31 02:00 EDT đã qua trước lúc bắt đầu; 11-01 02:00 EST = 07:00Z; 11-02 02:00 EST = 07:00Z
    expect(seen).toEqual(['2026-11-01T07:00:00.000Z', '2026-11-02T07:00:00.000Z', '2026-11-03T07:00:00.000Z']);
  });

  it('CMP-13: 0 2 * * * ở Asia/Ho_Chi_Minh không đổi qua các ngày đổi giờ của múi giờ khác', async () => {
    for (const start of ['2026-03-07T12:00:00Z', '2026-10-24T12:00:00Z', '2026-10-31T12:00:00Z']) {
      const seen = await marks('0 2 * * *', HO_CHI_MINH, start, 72 * HOUR);
      expect(seen.map((value) => value.slice(11))).toEqual(['19:00:00.000Z', '19:00:00.000Z', '19:00:00.000Z']);
      expect(new Set(gaps(seen))).toEqual(new Set([24 * HOUR]));
    }
  });
});

describe('CMP-13: scheduler an toàn khi tính mốc lỗi và khi đăng ký muộn', () => {
  it('CMP-13: nextMark ném trong callback timer thì log, dừng lịch của job đó và worker không sập', async () => {
    const { clock, registry, runs, scheduler, log } = build([
      job({ name: 'broken', schedule: '* * * * *' }),
      job({ name: 'healthy', schedule: '* * * * *' }),
    ]);
    scheduler.start();
    // Đổi lịch sau start thành lịch không bao giờ đến hạn: lần tính mốc kế tiếp trong `due` sẽ ném.
    (registry.list().find((j) => j.name === 'broken') as { schedule: string }).schedule = '0 0 31 2 *';
    await clock.advance(3 * MINUTE);
    expect(runs.rows.filter((row) => row.job === 'healthy')).toHaveLength(3);
    // Lượt đang đến hạn vẫn chạy; sau đó lịch của job dừng (không có mốc 00:02 và 00:03).
    expect(runs.rows.filter((row) => row.job === 'broken')).toEqual([
      { job: 'broken', scheduledFor: '2026-03-10T00:01:00.000Z' },
    ]);
    expect(log.text()).toContain('broken');
    expect(log.text()).not.toContain('0 0 31 2 *');
    await scheduler.stop(1_000);
  });

  it('CMP-13: register sau start() bị từ chối', () => {
    const { registry, scheduler } = build([job({ name: 'a' })]);
    scheduler.start();
    expect(() => registry.register(job({ name: 'late' }))).toThrow(/late|start/);
    expect(registry.list().map((j) => j.name)).toEqual(['a']);
  });
});

describe('CMP-13: lệnh worker', () => {
  const io = () => {
    const out: string[] = [];
    const err: string[] = [];
    return { out, err, io: { out: (line: string) => void out.push(line), err: (line: string) => void err.push(line) } };
  };
  const emptyRuntime = (): WorkerRuntime => ({
    scheduler: { start: () => undefined, stop: async () => ({ timedOut: false, running: [] }) },
    close: async () => undefined,
  });
  const deps = (commands: readonly WorkerCommand[], captured = io(), extra: Record<string, unknown> = {}) => ({
    commands,
    io: captured.io,
    logger: logCapture().logger,
    bootstrap: async () => emptyRuntime(),
    signals: new EventEmitter(),
    shutdownGraceMs: 1_000,
    ...extra,
  });

  it('CMP-13: registry lệnh worker chỉ có live-check (TK-35)', () => {
    expect(workerCommands.map((command) => command.name)).toEqual(['live-check']);
  });

  it('CMP-13: lệnh lạ thì in usage và exit 2, không chạy scheduler', async () => {
    const captured = io();
    const bootstrap = vi.fn(async () => emptyRuntime());
    const code = await runWorker(['no-such-command'], deps([], captured, { bootstrap }));
    expect(code).toBe(EXIT_USAGE);
    expect(EXIT_USAGE).toBe(2);
    expect(captured.err.join('\n')).toContain('Usage');
    expect(bootstrap).not.toHaveBeenCalled();
  });

  it('CMP-13: chạy lệnh đã đăng ký với tham số còn lại và trả exit code của nó, không chạy scheduler', async () => {
    const received: string[][] = [];
    const command: WorkerCommand = {
      name: 'probe',
      usage: 'probe [x]',
      run: async (args, out) => {
        received.push(args);
        out.out('kết quả');
        return 1;
      },
    };
    const captured = io();
    const bootstrap = vi.fn(async () => emptyRuntime());
    const code = await runWorker(['probe', 'a', 'b'], deps([command], captured, { bootstrap }));
    expect(code).toBe(1);
    expect(received).toEqual([['a', 'b']]);
    expect(captured.out).toEqual(['kết quả']);
    expect(bootstrap).not.toHaveBeenCalled();
  });

  it('CMP-13: usage liệt kê lệnh đã đăng ký', async () => {
    const captured = io();
    await runWorker(['zzz'], deps([{ name: 'probe', usage: 'probe [x]', run: async () => 0 }], captured));
    expect(captured.err.join('\n')).toContain('probe [x]');
  });

  it('CMP-13: lệnh ném lỗi thì exit 1 và không để lộ chi tiết lỗi', async () => {
    const captured = io();
    const log = logCapture();
    const command: WorkerCommand = {
      name: 'boom',
      usage: 'boom',
      run: async () => {
        throw new Error('LEAKMARK-hunter2');
      },
    };
    const code = await runWorker(['boom'], { ...deps([command], captured), logger: log.logger });
    expect(code).toBe(EXIT_FAILURE);
    expect(captured.err.join('\n') + captured.out.join('\n') + log.text()).not.toContain('hunter2');
  });

  it.each([-1, 256, 1.5, Number.NaN, '0' as unknown as number])(
    'CMP-13: exit code không hợp lệ %j thành 1',
    async (value) => {
      const command: WorkerCommand = { name: 'weird', usage: 'weird', run: async () => value };
      expect(await runWorker(['weird'], deps([command]))).toBe(EXIT_FAILURE);
    },
  );

  it('CMP-13: lệnh trả 0 thì exit 0', async () => {
    const command: WorkerCommand = { name: 'ok', usage: 'ok', run: async () => 0 };
    expect(await runWorker(['ok'], deps([command]))).toBe(EXIT_OK);
  });
});

describe('DEC-06: tắt êm khi nhận SIGTERM', () => {
  function runtime(stopResult = { timedOut: false, running: [] as string[] }) {
    const calls: string[] = [];
    const value: WorkerRuntime = {
      scheduler: {
        start: () => void calls.push('start'),
        stop: async (graceMs: number) => {
          calls.push(`stop:${graceMs}`);
          return stopResult;
        },
      },
      close: async () => void calls.push('close'),
    };
    return { calls, value };
  }
  const base = (bootstrap: () => Promise<WorkerRuntime>, signals: EventEmitter, graceMs = 7_000) => ({
    commands: [] as WorkerCommand[],
    io: { out: () => undefined, err: () => undefined },
    logger: logCapture().logger,
    bootstrap,
    signals,
    shutdownGraceMs: graceMs,
  });

  it('DEC-06: không có tham số thì chạy scheduler tới khi nhận SIGTERM, rồi stop với hạn chờ và đóng pool', async () => {
    const { calls, value } = runtime();
    const signals = new EventEmitter();
    let settled = false;
    const done = runWorker([], base(async () => value, signals)).then((code) => {
      settled = true;
      return code;
    });
    await settle();
    expect(calls).toEqual(['start']);
    expect(settled).toBe(false);
    signals.emit('SIGTERM');
    expect(await done).toBe(EXIT_OK);
    expect(calls).toEqual(['start', 'stop:7000', 'close']);
  });

  it('DEC-06: SIGINT cũng tắt êm', async () => {
    const { calls, value } = runtime();
    const signals = new EventEmitter();
    const done = runWorker([], base(async () => value, signals));
    await settle();
    signals.emit('SIGINT');
    expect(await done).toBe(EXIT_OK);
    expect(signals.listenerCount('SIGTERM')).toBe(0);
    expect(calls).toEqual(['start', 'stop:7000', 'close']);
  });

  it('DEC-06: còn job chạy khi hết hạn chờ thì vẫn đóng pool và exit 1', async () => {
    const { calls, value } = runtime({ timedOut: true, running: ['stuck'] });
    const signals = new EventEmitter();
    const log = logCapture();
    const done = runWorker([], { ...base(async () => value, signals), logger: log.logger });
    await settle();
    signals.emit('SIGTERM');
    expect(await done).toBe(EXIT_FAILURE);
    expect(calls).toEqual(['start', 'stop:7000', 'close']);
    expect(log.text()).toContain('stuck');
  });

  it('DEC-06: gỡ listener tín hiệu khi tắt xong', async () => {
    const { value } = runtime();
    const signals = new EventEmitter();
    const done = runWorker([], base(async () => value, signals));
    await settle();
    signals.emit('SIGTERM');
    await done;
    expect(signals.listenerCount('SIGTERM')).toBe(0);
    expect(signals.listenerCount('SIGINT')).toBe(0);
  });

  it('DEC-06: khởi động scheduler lỗi thì exit 1, không để lộ chi tiết, đóng pool', async () => {
    const calls: string[] = [];
    const log = logCapture();
    const value: WorkerRuntime = {
      scheduler: {
        start: () => {
          throw new Error('LEAKMARK-s3cret');
        },
        stop: async () => ({ timedOut: false, running: [] }),
      },
      close: async () => void calls.push('close'),
    };
    const code = await runWorker([], { ...base(async () => value, new EventEmitter()), logger: log.logger });
    expect(code).toBe(EXIT_FAILURE);
    expect(calls).toEqual(['close']);
    expect(log.text()).not.toContain('s3cret');
  });

  it('DEC-06: đóng pool treo quá hạn thì không chờ mãi, exit 1', async () => {
    const { value } = runtime();
    const signals = new EventEmitter();
    const log = logCapture();
    const hanging: WorkerRuntime = { scheduler: value.scheduler, close: () => new Promise<void>(() => undefined) };
    const done = runWorker([], {
      ...base(async () => hanging, signals),
      logger: log.logger,
      closeTimeoutMs: 10,
    });
    await settle();
    signals.emit('SIGTERM');
    expect(await done).toBe(EXIT_FAILURE);
    expect(log.text()).toContain('pool');
  });

  it('DEC-06: đóng pool lỗi thì exit 1, không để lộ chi tiết', async () => {
    const { value } = runtime();
    const signals = new EventEmitter();
    const log = logCapture();
    const failing: WorkerRuntime = {
      scheduler: value.scheduler,
      close: async () => Promise.reject(new Error('LEAKMARK-s3cret')),
    };
    const done = runWorker([], { ...base(async () => failing, signals), logger: log.logger });
    await settle();
    signals.emit('SIGTERM');
    expect(await done).toBe(EXIT_FAILURE);
    expect(log.text()).not.toContain('s3cret');
  });

  it('DEC-06: dừng scheduler lỗi thì exit 1 và vẫn đóng pool', async () => {
    const calls: string[] = [];
    const signals = new EventEmitter();
    const failing: WorkerRuntime = {
      scheduler: {
        start: () => undefined,
        stop: async () => Promise.reject(new Error('x')),
      },
      close: async () => void calls.push('close'),
    };
    const done = runWorker([], base(async () => failing, signals));
    await settle();
    signals.emit('SIGTERM');
    expect(await done).toBe(EXIT_FAILURE);
    expect(calls).toEqual(['close']);
  });

  it('DEC-06: dựng runtime lỗi (thiếu cấu hình) thì exit 1, không để lộ chi tiết', async () => {
    const log = logCapture();
    const code = await runWorker([], {
      ...base(async () => Promise.reject(new Error('LEAKMARK-s3cret')), new EventEmitter()),
      logger: log.logger,
    });
    expect(code).toBe(EXIT_FAILURE);
    expect(log.text()).not.toContain('s3cret');
  });
});

describe('CMP-13: job_run trên PostgreSQL', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = createPool(database.connectionUri);
    dir = mkdtempSync(join(tmpdir(), 'job-run-'));
    copyFileSync(join(MIGRATIONS_DIR, '0009_ops.sql'), join(dir, '0009_ops.sql'));
    await runMigrations(pool, { dir });
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE job_run');
  });

  const rows = async () =>
    (
      await pool.query<{ job: string; scheduled_for: Date; finished_at_ok: boolean }>(
        `SELECT job, scheduled_for, (finished_at <= now() AND finished_at > now() - interval '1 minute') AS finished_at_ok
           FROM job_run ORDER BY scheduled_for`,
      )
    ).rows;

  it('CMP-13: record ghi một dòng (job, scheduled_for, finished_at) với finished_at là giờ DB', async () => {
    await new JobRunRepository(pool).record('health-check', new Date('2026-03-10T00:15:00Z'));
    const result = await rows();
    expect(result).toHaveLength(1);
    expect(result[0].job).toBe('health-check');
    expect(result[0].scheduled_for.toISOString()).toBe('2026-03-10T00:15:00.000Z');
    expect(result[0].finished_at_ok).toBe(true);
  });

  it('CMP-13: scheduler với repository thật ghi mốc 02:00 giờ công ty (19:00 UTC) vào job_run', async () => {
    const { clock, scheduler } = build([job({ name: 'reconcile', schedule: '0 2 * * *' })], {
      timezone: HO_CHI_MINH,
      runs: new JobRunRepository(pool),
    });
    scheduler.start();
    await clock.advance(24 * HOUR);
    await scheduler.stop(10_000);
    const result = await rows();
    expect(result.map((row) => [row.job, row.scheduled_for.toISOString(), row.finished_at_ok])).toEqual([
      ['reconcile', '2026-03-10T19:00:00.000Z', true],
    ]);
  });

  it('CMP-13: job lỗi không để lại dòng job_run trên PostgreSQL', async () => {
    const { clock, scheduler } = build(
      [
        job({
          name: 'failing',
          run: async () => {
            throw new Error('x');
          },
        }),
      ],
      { runs: new JobRunRepository(pool) },
    );
    scheduler.start();
    await clock.advance(10 * MINUTE);
    await scheduler.stop(10_000);
    expect(await rows()).toEqual([]);
  });
});

describe('CMP-13: JobsModule', () => {
  let database: TestDatabase;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    dir = mkdtempSync(join(tmpdir(), 'jobs-module-'));
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await database?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  afterEach(() => vi.unstubAllEnvs());

  it('CMP-13: JobsModule dựng JobRegistry, JobRunRepository và JobScheduler dùng múi giờ company.timezone của cấu hình', async () => {
    const file = join(dir, 'config.yaml');
    writeFileSync(
      file,
      [
        'ops:',
        '  mailbox: ops@example.test',
        'release:',
        '  lock_stale_after: 15m',
        'web:',
        '  origin: https://app.example.test',
        'http:',
        '  body_limit_bytes: 1048576',
        'gmail_push:',
        '  oidc_audience: https://app.example.test/internal/gmail/push',
        '  oidc_service_account: push@example.test',
        'mail:',
        '  signing_key_param: /test/secrets/mail-signing-key',
        '  temp_dir: /tmp/mail-alias',
        'company:',
        '  timezone: America/New_York',
      ].join('\n'),
    );
    vi.stubEnv('CONFIG_FILE', file);
    vi.stubEnv('DATABASE_URL', database.connectionUri);
    const context = await NestFactory.createApplicationContext(JobsModule, { logger: false });
    try {
      expect(context.get(JobRegistry)).toBeInstanceOf(JobRegistry);
      expect(context.get(JobRunRepository)).toBeInstanceOf(JobRunRepository);
      expect(context.get(JobScheduler).timezone).toBe('America/New_York');
    } finally {
      await context.close();
    }
  });
});
