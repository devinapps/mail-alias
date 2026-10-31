import 'reflect-metadata';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '../../src/common/logging/logger';
import { MIGRATIONS_DIR, runMigrations } from '../../src/db/migrate';
import { createPool } from '../../src/db/pool';
import { PgJobRunLookup, type JobRunLookup, withCatchUp } from '../../src/jobs/catch-up';
import {
  type Clock,
  type JobDefinition,
  JobRegistry,
  JobScheduler,
  type JobRunRecorder,
  nextMark,
  scheduleTimezone,
} from '../../src/jobs/job-registry';
import { JobRunRepository } from '../../src/jobs/job-run.repository';
import { previousMark } from '../../src/jobs/schedule';
import { JobsModule } from '../../src/jobs/jobs.module';
import { workerRuntime } from '../../src/worker';
import { createTestDatabase, type TestDatabase } from '../support/postgres';

const STARTUP_TIMEOUT_MS = 120_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const HO_CHI_MINH = 'Asia/Ho_Chi_Minh';
const NEW_YORK = 'America/New_York';

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

// Đồng hồ giả lập như của job-registry.test.ts: không sleep thật, không phụ thuộc giờ máy.
class FakeClock implements Clock {
  private current: number;
  private timers: { at: number; callback: () => void }[] = [];

  constructor(start: number) {
    this.current = start;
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

  async advance(ms: number): Promise<void> {
    const target = this.current + ms;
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
  lookups: { job: string; scheduledFor: string }[] = [];

  async record(job: string, scheduledFor: Date): Promise<void> {
    this.rows.push({ job, scheduledFor: scheduledFor.toISOString() });
  }

  async has(job: string, scheduledFor: Date): Promise<boolean> {
    this.lookups.push({ job, scheduledFor: scheduledFor.toISOString() });
    return this.rows.some((row) => row.job === job && row.scheduledFor === scheduledFor.toISOString());
  }
}

function logCapture() {
  const lines: string[] = [];
  const logger = createLogger({ stream: { write: (chunk: string) => void lines.push(chunk) } });
  return { logger, text: () => lines.join('') };
}

function job(overrides: Partial<JobDefinition> & { name: string }): JobDefinition {
  return { schedule: '0 2 * * *', catchUp: true, run: async () => undefined, ...overrides };
}

interface BuildOptions {
  start: string;
  timezone?: string;
  runs?: MemoryRuns;
  lookup?: JobRunLookup;
  recorder?: JobRunRecorder;
  clock?: FakeClock;
}

// Dựng đúng đường worker.ts dùng: JobScheduler bọc bằng withCatchUp.
function build(jobs: JobDefinition[], options: BuildOptions) {
  const clock = options.clock ?? new FakeClock(Date.parse(options.start));
  const runs = options.runs ?? new MemoryRuns();
  const registry = new JobRegistry();
  for (const definition of jobs) registry.register(definition);
  const log = logCapture();
  const scheduler = new JobScheduler({
    registry,
    runs: options.recorder ?? runs,
    timezone: options.timezone ?? 'UTC',
    logger: log.logger,
    clock,
  });
  const runtime = withCatchUp(scheduler, { registry, lookup: options.lookup ?? runs, logger: log.logger, clock });
  return { clock, runs, registry, scheduler, runtime, log };
}

describe('CMP-13: previousMark (mốc lịch gần nhất đã qua)', () => {
  const at = (schedule: string, zone: string, iso: string) => previousMark(schedule, zone, new Date(iso))?.toISOString();

  it('CMP-13: lịch phút lấy mốc gần nhất không muộn hơn thời điểm đưa vào (đúng mốc thì lấy chính mốc đó)', () => {
    expect(at('*/10 * * * *', 'UTC', '2026-03-10T00:10:00.000Z')).toBe('2026-03-10T00:10:00.000Z');
    expect(at('*/10 * * * *', 'UTC', '2026-03-10T00:10:00.001Z')).toBe('2026-03-10T00:10:00.000Z');
    expect(at('*/10 * * * *', 'UTC', '2026-03-10T00:09:59.999Z')).toBe('2026-03-10T00:00:00.000Z');
    expect(at('* * * * *', 'UTC', '2026-03-10T00:07:30.500Z')).toBe('2026-03-10T00:07:00.000Z');
  });

  it('CMP-13: 02:00 hằng ngày tính theo múi giờ công ty, khác UTC', () => {
    expect(at('0 2 * * *', HO_CHI_MINH, '2026-03-10T00:00:00Z')).toBe('2026-03-09T19:00:00.000Z');
    expect(at('0 2 * * *', HO_CHI_MINH, '2026-03-09T19:00:00Z')).toBe('2026-03-09T19:00:00.000Z');
    expect(at('0 2 * * *', HO_CHI_MINH, '2026-03-09T18:59:59Z')).toBe('2026-03-08T19:00:00.000Z');
    expect(at('0 2 * * *', 'UTC', '2026-03-10T02:30:00Z')).toBe('2026-03-10T02:00:00.000Z');
  });

  it('CMP-13: lịch dưới một ngày tính theo UTC dù múi giờ công ty khác (cùng quy tắc scheduleTimezone)', () => {
    expect(at('*/15 * * * *', HO_CHI_MINH, '2026-03-10T00:20:00Z')).toBe('2026-03-10T00:15:00.000Z');
    expect(at('0 * * * *', HO_CHI_MINH, '2026-03-10T05:40:00Z')).toBe('2026-03-10T05:00:00.000Z');
  });

  it('CMP-13: DST tiến giờ 2026-03-08 ở America/New_York: 02:00 không tồn tại, mốc là 03:00 EDT = 07:00Z', () => {
    expect(at('0 2 * * *', NEW_YORK, '2026-03-08T06:59:59Z')).toBe('2026-03-07T07:00:00.000Z');
    expect(at('0 2 * * *', NEW_YORK, '2026-03-08T07:00:00Z')).toBe('2026-03-08T07:00:00.000Z');
    expect(at('0 2 * * *', NEW_YORK, '2026-03-08T12:00:00Z')).toBe('2026-03-08T07:00:00.000Z');
    expect(at('0 2 * * *', NEW_YORK, '2026-03-09T06:00:00Z')).toBe('2026-03-09T06:00:00.000Z');
  });

  it('CMP-13: DST lùi giờ 2026-11-01 ở America/New_York: mốc 02:00 EST = 07:00Z, đúng một mốc trong ngày', () => {
    expect(at('0 2 * * *', NEW_YORK, '2026-11-01T06:30:00Z')).toBe('2026-10-31T06:00:00.000Z');
    expect(at('0 2 * * *', NEW_YORK, '2026-11-01T06:59:59Z')).toBe('2026-10-31T06:00:00.000Z');
    expect(at('0 2 * * *', NEW_YORK, '2026-11-01T07:00:00Z')).toBe('2026-11-01T07:00:00.000Z');
    expect(at('0 2 * * *', NEW_YORK, '2026-11-01T20:00:00Z')).toBe('2026-11-01T07:00:00.000Z');
  });

  it('CMP-13: */15 ở America/New_York sau khi lùi giờ vẫn cách đúng 15 phút (tính theo UTC)', () => {
    expect(at('*/15 * * * *', NEW_YORK, '2026-11-01T06:20:00Z')).toBe('2026-11-01T06:15:00.000Z');
    expect(at('*/15 * * * *', NEW_YORK, '2026-11-01T05:50:00Z')).toBe('2026-11-01T05:45:00.000Z');
    expect(at('*/15 * * * *', NEW_YORK, '2026-03-08T07:20:00Z')).toBe('2026-03-08T07:15:00.000Z');
  });

  it.each([
    ['0 2 * * *', NEW_YORK, '2026-03-07T00:00:00Z', 3 * DAY],
    ['0 2 * * *', NEW_YORK, '2026-10-31T00:00:00Z', 3 * DAY],
    ['*/15 * * * *', NEW_YORK, '2026-11-01T03:00:00Z', 6 * HOUR],
    ['0 * * * *', NEW_YORK, '2026-03-08T05:00:00Z', 6 * HOUR],
    ['0 2 * * *', HO_CHI_MINH, '2026-03-07T00:00:00Z', 3 * DAY],
    ['30 3 * * 1', 'Europe/Stockholm', '2026-10-20T00:00:00Z', 14 * DAY],
  ])('CMP-13: previousMark khớp mốc scheduler hẹn (nextMark) với lịch %j ở %s từ %s', (schedule, zone, startIso, span) => {
    const start = Date.parse(startIso);
    // Dãy mốc đi tiến bằng đúng hàm scheduler dùng, bắt đầu trước cửa sổ kiểm.
    const marks: number[] = [];
    const effective = scheduleTimezone(schedule, zone);
    for (let cursor = nextMark(schedule, effective, new Date(start - 8 * DAY)); cursor.getTime() <= start + span + DAY; ) {
      marks.push(cursor.getTime());
      cursor = nextMark(schedule, effective, cursor);
    }
    for (let t = start; t <= start + span; t += 7 * MINUTE + 13_000) {
      const expected = [...marks].reverse().find((mark) => mark <= t);
      expect(previousMark(schedule, zone, new Date(t))?.getTime(), new Date(t).toISOString()).toBe(expected);
    }
  });

  // Giới hạn đã biết của croner 10.0.1: ở giờ lặp của ngày lùi giờ, previousRuns có thể trả mốc của NGÀY TRƯỚC cho lịch có
  // phút khác 0 (nextRun thì đúng). Chỉ lịch phút 0 và lịch dưới một ngày (UTC) được bảo đảm. Test ghim hành vi này để khi
  // croner sửa, test đỏ và comment giới hạn ở schedule.ts được gỡ.
  it('CMP-13: giới hạn đã biết: 30 1 * * * ở America/New_York trong giờ lặp 2026-11-01 croner trả mốc của ngày trước', () => {
    // Mốc đúng là 2026-11-01T05:30:00Z (01:30 EDT).
    expect(at('30 1 * * *', NEW_YORK, '2026-11-01T06:00:54Z')).toBe('2026-10-31T05:30:00.000Z');
    expect(nextMark('30 1 * * *', NEW_YORK, new Date('2026-10-31T06:00:00Z')).toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  it('CMP-13: giới hạn đã biết: 30 2 * * * ở Europe/Stockholm trong giờ lặp 2026-10-25 croner trả mốc của ngày trước', () => {
    // Mốc đúng là 2026-10-25T00:30:00Z (02:30 CEST).
    expect(at('30 2 * * *', 'Europe/Stockholm', '2026-10-25T01:05:00Z')).toBe('2026-10-24T00:30:00.000Z');
    expect(nextMark('30 2 * * *', 'Europe/Stockholm', new Date('2026-10-24T12:00:00Z')).toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('CMP-13: lịch chỉ có mốc ngày 29/2 mà croner không tính lùi được thì ném lỗi, không trả mốc sai', () => {
    expect(() => previousMark('0 0 29 2 *', 'UTC', new Date('2026-10-28T00:00:00Z'))).toThrow();
  });
});

describe('CMP-13: chạy bù lúc khởi động', () => {
  it('CMP-13: khởi động lúc 02:30 giờ công ty, chưa có job_run của 02:00 thì chạy đúng một lần với scheduled_for 02:00', async () => {
    const seen: string[] = [];
    const { runs, runtime } = build(
      [job({ name: 'reconcile', run: async (c) => void seen.push(c.scheduledFor.toISOString()) })],
      { start: '2026-03-09T19:30:00Z', timezone: HO_CHI_MINH },
    );
    runtime.start();
    await settle();
    expect(seen).toEqual(['2026-03-09T19:00:00.000Z']);
    expect(runs.rows).toEqual([{ job: 'reconcile', scheduledFor: '2026-03-09T19:00:00.000Z' }]);
    await runtime.stop(1_000);
  });

  it('CMP-13: đã có dòng job_run của mốc gần nhất thì không chạy bù', async () => {
    const runs = new MemoryRuns();
    runs.rows.push({ job: 'reconcile', scheduledFor: '2026-03-09T19:00:00.000Z' });
    let calls = 0;
    const { runtime } = build([job({ name: 'reconcile', run: async () => void (calls += 1) })], {
      start: '2026-03-09T19:30:00Z',
      timezone: HO_CHI_MINH,
      runs,
    });
    runtime.start();
    await settle();
    expect(calls).toBe(0);
    expect(runs.rows).toHaveLength(1);
    await runtime.stop(1_000);
  });

  it('CMP-13: dòng job_run của job khác hoặc của mốc khác không che mốc gần nhất', async () => {
    const runs = new MemoryRuns();
    runs.rows.push({ job: 'other', scheduledFor: '2026-03-09T19:00:00.000Z' });
    runs.rows.push({ job: 'reconcile', scheduledFor: '2026-03-08T19:00:00.000Z' });
    let calls = 0;
    const { runtime } = build([job({ name: 'reconcile', run: async () => void (calls += 1) })], {
      start: '2026-03-09T19:30:00Z',
      timezone: HO_CHI_MINH,
      runs,
    });
    runtime.start();
    await settle();
    expect(calls).toBe(1);
    await runtime.stop(1_000);
  });

  it('DEC-06: worker tắt 3 ngày không chạy, khởi động lại chỉ chạy bù một lượt (mốc gần nhất), không ba', async () => {
    const seen: string[] = [];
    const runs = new MemoryRuns();
    runs.rows.push({ job: 'reconcile', scheduledFor: '2026-03-09T02:00:00.000Z' });
    const { runtime } = build(
      [job({ name: 'reconcile', run: async (c) => void seen.push(c.scheduledFor.toISOString()) })],
      { start: '2026-03-12T10:00:00Z', runs },
    );
    runtime.start();
    await settle();
    // 03-10, 03-11, 03-12 02:00 đều lỡ; chỉ mốc gần nhất được chạy bù.
    expect(seen).toEqual(['2026-03-12T02:00:00.000Z']);
    await runtime.stop(1_000);
  });

  it('DEC-06: lịch phút cũng chỉ chạy bù một lượt dù đã lỡ nhiều mốc', async () => {
    const seen: string[] = [];
    const { runtime } = build(
      [job({ name: 'health-check', schedule: '*/15 * * * *', run: async (c) => void seen.push(c.scheduledFor.toISOString()) })],
      { start: '2026-03-10T05:07:00Z' },
    );
    runtime.start();
    await settle();
    expect(seen).toEqual(['2026-03-10T05:00:00.000Z']);
    await runtime.stop(1_000);
  });

  it('DEC-06: khởi động đúng vào mốc lịch thì mốc đó được chạy bù (scheduler chỉ hẹn mốc sau đó)', async () => {
    const seen: string[] = [];
    const { runtime } = build(
      [job({ name: 'health-check', schedule: '*/15 * * * *', run: async (c) => void seen.push(c.scheduledFor.toISOString()) })],
      { start: '2026-03-10T05:15:00Z' },
    );
    runtime.start();
    await settle();
    expect(seen).toEqual(['2026-03-10T05:15:00.000Z']);
    await runtime.stop(1_000);
  });

  it('DEC-06: job đánh dấu catchUp=false bị bỏ qua, không chạy và không truy vấn job_run', async () => {
    let calls = 0;
    const { runs, runtime } = build(
      [
        job({ name: 'resource-alert', schedule: '* * * * *', catchUp: false, run: async () => void (calls += 1) }),
        job({ name: 'reconcile' }),
      ],
      { start: '2026-03-10T05:07:00Z' },
    );
    runtime.start();
    await settle();
    expect(calls).toBe(0);
    expect(runs.rows).toEqual([{ job: 'reconcile', scheduledFor: '2026-03-10T02:00:00.000Z' }]);
    expect(runs.lookups.map((lookup) => lookup.job)).toEqual(['reconcile']);
    await runtime.stop(1_000);
  });

  it('CMP-13: job lỗi ở lần chạy bù thì không ghi job_run, không sập khởi động, log không lộ chi tiết lỗi', async () => {
    let healthy = 0;
    const { runs, runtime, log } = build(
      [
        job({
          name: 'flaky',
          run: async () => {
            throw new Error('LEAKMARK-s3cret');
          },
        }),
        job({ name: 'fine', run: async () => void (healthy += 1) }),
      ],
      { start: '2026-03-10T05:07:00Z' },
    );
    runtime.start();
    await settle();
    expect(runs.rows).toEqual([{ job: 'fine', scheduledFor: '2026-03-10T02:00:00.000Z' }]);
    expect(healthy).toBe(1);
    expect(log.text()).toContain('flaky');
    expect(log.text()).not.toContain('s3cret');
    await runtime.stop(1_000);
  });

  it('CMP-13: lần chạy bù lỗi không để dấu, nên lần khởi động sau lại chạy bù mốc đó', async () => {
    const runs = new MemoryRuns();
    let calls = 0;
    const flaky = job({
      name: 'flaky',
      run: async () => {
        calls += 1;
        if (calls === 1) throw new Error('boom');
      },
    });
    const first = build([flaky], { start: '2026-03-10T05:07:00Z', runs });
    first.runtime.start();
    await settle();
    await first.runtime.stop(1_000);
    expect(runs.rows).toEqual([]);

    const second = build([flaky], { start: '2026-03-10T05:09:00Z', runs });
    second.runtime.start();
    await settle();
    expect(calls).toBe(2);
    expect(runs.rows).toEqual([{ job: 'flaky', scheduledFor: '2026-03-10T02:00:00.000Z' }]);
    await second.runtime.stop(1_000);
  });

  it('CMP-13: mốc lỗi rồi mốc sau thành công thì KHÔNG chạy bù mốc lỗi (hành vi theo lựa chọn của TK-25)', async () => {
    const runs = new MemoryRuns();
    runs.rows.push({ job: 'flaky', scheduledFor: '2026-03-10T00:00:00.000Z' });
    const seen: string[] = [];
    const flaky = job({
      name: 'flaky',
      schedule: '*/10 * * * *',
      run: async (c) => {
        seen.push(c.scheduledFor.toISOString());
        if (seen.length === 1) throw new Error('boom');
      },
    });
    const first = build([flaky], { start: '2026-03-10T00:05:00Z', runs });
    first.runtime.start();
    await first.clock.advance(20 * MINUTE);
    await first.runtime.stop(1_000);
    // mốc 00:10 lỗi (không ghi), mốc 00:20 thành công
    expect(seen).toEqual(['2026-03-10T00:10:00.000Z', '2026-03-10T00:20:00.000Z']);
    expect(runs.rows.map((row) => row.scheduledFor)).toEqual(['2026-03-10T00:00:00.000Z', '2026-03-10T00:20:00.000Z']);

    const second = build([flaky], { start: '2026-03-10T00:26:00Z', runs });
    second.runtime.start();
    await settle();
    // mốc gần nhất là 00:20 đã có dòng: mốc lỗi 00:10 không được chạy bù.
    expect(seen).toHaveLength(2);
    expect(runs.rows).toHaveLength(2);
    await second.runtime.stop(1_000);
  });

  it('CMP-13: chạy bù không chặn scheduler: mốc kế vẫn chạy đúng giờ sau khi chạy bù xong', async () => {
    const seen: string[] = [];
    const { clock, runs, runtime } = build(
      [job({ name: 'reconcile', run: async (c) => void seen.push(c.scheduledFor.toISOString()) })],
      { start: '2026-03-10T05:00:00Z' },
    );
    runtime.start();
    await settle();
    await clock.advance(DAY);
    expect(seen).toEqual(['2026-03-10T02:00:00.000Z', '2026-03-11T02:00:00.000Z']);
    expect(runs.rows.map((row) => row.scheduledFor)).toEqual(['2026-03-10T02:00:00.000Z', '2026-03-11T02:00:00.000Z']);
    await runtime.stop(1_000);
  });

  it('CMP-13: start() không chờ chạy bù (job chạy bù treo không chặn scheduler)', async () => {
    const { clock, runs, runtime } = build(
      [
        job({ name: 'hung', run: () => new Promise<void>(() => undefined) }),
        job({ name: 'tick', schedule: '* * * * *', catchUp: false }),
      ],
      { start: '2026-03-10T05:00:00Z' },
    );
    runtime.start();
    await clock.advance(3 * MINUTE);
    expect(runs.rows.filter((row) => row.job === 'tick')).toHaveLength(3);
    const stopping = runtime.stop(1);
    await settle();
    await clock.advance(1);
    expect((await stopping).running).toEqual(['hung']);
  });

  it('DEC-06: chạy bù không chạy chồng với lượt theo lịch của cùng job: mốc gần nhất đang chạy thì bỏ', async () => {
    let release: () => void = () => undefined;
    let active = 0;
    let maxActive = 0;
    const started: string[] = [];
    const runs = new MemoryRuns();
    // Tra job_run chậm: lượt theo lịch 05:10 bắt đầu trước khi chạy bù kịp quyết định.
    let finishLookup: () => void = () => undefined;
    const lookup: JobRunLookup = {
      has: async (name, scheduledFor) => {
        await new Promise<void>((resolve) => (finishLookup = resolve));
        return runs.has(name, scheduledFor);
      },
    };
    const { clock, runtime, log } = build(
      [
        job({
          name: 'slow',
          schedule: '*/10 * * * *',
          run: async (c) => {
            started.push(c.scheduledFor.toISOString());
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise<void>((resolve) => (release = resolve));
            active -= 1;
          },
        }),
      ],
      { start: '2026-03-10T05:05:00Z', runs, lookup },
    );
    runtime.start();
    await clock.advance(5 * MINUTE);
    expect(started).toEqual(['2026-03-10T05:10:00.000Z']);
    finishLookup();
    await settle();
    expect(started).toEqual(['2026-03-10T05:10:00.000Z']);
    expect(maxActive).toBe(1);
    expect(log.text()).toContain('đang chạy');
    release();
    await settle();
    await runtime.stop(1_000);
  });

  it('DEC-06: nhận tín hiệu dừng trước khi tra job_run xong thì không bắt đầu lượt chạy bù nào', async () => {
    let finishLookup: () => void = () => undefined;
    let calls = 0;
    const runs = new MemoryRuns();
    const lookup: JobRunLookup = {
      has: async (name, scheduledFor) => {
        await new Promise<void>((resolve) => (finishLookup = resolve));
        return runs.has(name, scheduledFor);
      },
    };
    const { runtime } = build([job({ name: 'a', run: async () => void (calls += 1) })], {
      start: '2026-03-10T05:00:00Z',
      runs,
      lookup,
    });
    runtime.start();
    await settle();
    await runtime.stop(1_000);
    finishLookup();
    await settle();
    expect(calls).toBe(0);
    expect(runs.rows).toEqual([]);
  });

  it('CMP-13: stop chờ lượt chạy bù đang chạy xong và nó vẫn được ghi job_run', async () => {
    let finish: () => void = () => undefined;
    const { runs, runtime } = build(
      [job({ name: 'busy', run: () => new Promise<void>((resolve) => (finish = resolve)) })],
      { start: '2026-03-10T05:00:00Z' },
    );
    runtime.start();
    await settle();
    let stopped = false;
    const stopping = runtime.stop(60_000).then((result) => {
      stopped = true;
      return result;
    });
    await settle();
    expect(stopped).toBe(false);
    finish();
    expect(await stopping).toEqual({ timedOut: false, running: [] });
    expect(runs.rows).toEqual([{ job: 'busy', scheduledFor: '2026-03-10T02:00:00.000Z' }]);
  });

  it('CMP-13: tra job_run lỗi hoặc lịch không tính được mốc thì log, job khác vẫn chạy bù, không sập khởi động', async () => {
    const runs = new MemoryRuns();
    let calls = 0;
    const lookup: JobRunLookup = {
      has: async (name, scheduledFor) => {
        if (name === 'db-down') throw new Error('LEAKMARK-postgres://u:hunter2@db');
        return runs.has(name, scheduledFor);
      },
    };
    const { runtime, log } = build(
      [
        job({ name: 'db-down' }),
        job({ name: 'leap-day', schedule: '0 0 29 2 *' }),
        job({ name: 'fine', run: async () => void (calls += 1) }),
      ],
      { start: '2026-10-28T05:00:00Z', runs, lookup },
    );
    runtime.start();
    await settle();
    expect(calls).toBe(1);
    expect(log.text()).toContain('db-down');
    expect(log.text()).toContain('leap-day');
    expect(log.text()).not.toContain('hunter2');
    await runtime.stop(1_000);
  });

  it('CMP-13: lỗi ghi job_run sau lượt chạy bù chỉ được log', async () => {
    const failingRecorder: JobRunRecorder = {
      record: async () => {
        throw new Error('LEAKMARK-s3cret');
      },
    };
    const { runtime, log } = build([job({ name: 'a' })], { start: '2026-03-10T05:00:00Z', recorder: failingRecorder });
    runtime.start();
    await settle();
    expect(log.text()).toContain('job_run');
    expect(log.text()).not.toContain('s3cret');
    await runtime.stop(1_000);
  });

  it('DEC-06: DST tiến giờ 2026-03-08 ở America/New_York: khởi động 04:00 EDT chạy bù một lượt với mốc 03:00 EDT = 07:00Z', async () => {
    const seen: string[] = [];
    const { runtime } = build(
      [job({ name: 'reconcile', run: async (c) => void seen.push(c.scheduledFor.toISOString()) })],
      { start: '2026-03-08T08:00:00Z', timezone: NEW_YORK },
    );
    runtime.start();
    await settle();
    expect(seen).toEqual(['2026-03-08T07:00:00.000Z']);
    await runtime.stop(1_000);
  });

  it('DEC-06: DST lùi giờ 2026-11-01 ở America/New_York: 01:30 EST còn mốc 10-31 02:00 EDT; 03:00 EST là mốc 02:00 EST', async () => {
    const before: string[] = [];
    const early = build([job({ name: 'reconcile', run: async (c) => void before.push(c.scheduledFor.toISOString()) })], {
      start: '2026-11-01T06:30:00Z',
      timezone: NEW_YORK,
    });
    early.runtime.start();
    await settle();
    await early.runtime.stop(1_000);
    expect(before).toEqual(['2026-10-31T06:00:00.000Z']);

    const after: string[] = [];
    const late = build([job({ name: 'reconcile', run: async (c) => void after.push(c.scheduledFor.toISOString()) })], {
      start: '2026-11-01T08:00:00Z',
      timezone: NEW_YORK,
    });
    late.runtime.start();
    await settle();
    await late.runtime.stop(1_000);
    expect(after).toEqual(['2026-11-01T07:00:00.000Z']);
  });

  it('CMP-13: stop và start của lớp bọc chuyển tiếp cho JobScheduler (start hai lần vẫn bị từ chối)', async () => {
    const { runtime } = build([job({ name: 'a' })], { start: '2026-03-10T05:00:00Z' });
    runtime.start();
    expect(() => runtime.start()).toThrow();
    await runtime.stop(1_000);
  });
});

describe('CMP-13: JobScheduler.launch', () => {
  it('CMP-13: launch trả busy khi job đang chạy và stopped sau stop(), chỉ started khi chạy được', async () => {
    const { clock, scheduler, registry } = build([job({ name: 'a', run: () => new Promise<void>(() => undefined) })], {
      start: '2026-03-10T05:00:00Z',
    });
    const definition = registry.list()[0];
    expect(scheduler.launch(definition, new Date('2026-03-10T02:00:00Z'))).toBe('started');
    expect(scheduler.launch(definition, new Date('2026-03-10T02:00:00Z'))).toBe('busy');
    const stopping = scheduler.stop(1);
    await settle();
    await clock.advance(1);
    await stopping;
    expect(scheduler.launch(definition, new Date('2026-03-10T02:00:00Z'))).toBe('stopped');
  });
});

describe('CMP-13: chạy bù với job_run thật trên PostgreSQL', () => {
  let database: TestDatabase;
  let pool: Pool;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    pool = createPool(database.connectionUri);
    dir = mkdtempSync(join(tmpdir(), 'catch-up-'));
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
    (await pool.query<{ job: string; scheduled_for: Date }>('SELECT job, scheduled_for FROM job_run ORDER BY scheduled_for'))
      .rows.map((row) => `${row.job}@${row.scheduled_for.toISOString()}`);

  function buildReal(jobs: JobDefinition[], start: string, timezone = HO_CHI_MINH) {
    return build(jobs, {
      start,
      timezone,
      lookup: new PgJobRunLookup(pool),
      recorder: new JobRunRepository(pool),
    });
  }

  it('CMP-13: PgJobRunLookup.has đúng khi có và khi không có dòng (job, scheduled_for)', async () => {
    const lookup = new PgJobRunLookup(pool);
    await new JobRunRepository(pool).record('reconcile', new Date('2026-03-09T19:00:00Z'));
    expect(await lookup.has('reconcile', new Date('2026-03-09T19:00:00Z'))).toBe(true);
    expect(await lookup.has('reconcile', new Date('2026-03-09T19:15:00Z'))).toBe(false);
    expect(await lookup.has('health-check', new Date('2026-03-09T19:00:00Z'))).toBe(false);
  });

  it("CMP-13: tên job là tham số, không ghép vào SQL (job tên `x' OR '1'='1` không khớp dòng nào)", async () => {
    await new JobRunRepository(pool).record('reconcile', new Date('2026-03-09T19:00:00Z'));
    expect(await new PgJobRunLookup(pool).has("x' OR '1'='1", new Date('2026-03-09T19:00:00Z'))).toBe(false);
  });

  it('CMP-13: khởi động 02:30 giờ công ty chưa có dòng thì ghi đúng một dòng job_run 02:00, khởi động lại thì không ghi thêm', async () => {
    let calls = 0;
    const definition = job({ name: 'reconcile', run: async () => void (calls += 1) });
    const first = buildReal([definition], '2026-03-09T19:30:00Z');
    first.runtime.start();
    await first.runtime.whenCaughtUp();
    await first.runtime.stop(10_000);
    expect(await rows()).toEqual(['reconcile@2026-03-09T19:00:00.000Z']);

    const second = buildReal([definition], '2026-03-09T19:40:00Z');
    second.runtime.start();
    await second.runtime.whenCaughtUp();
    await second.runtime.stop(10_000);
    expect(calls).toBe(1);
    expect(await rows()).toEqual(['reconcile@2026-03-09T19:00:00.000Z']);
  });

  it('CMP-13: mỗi job catchUp một truy vấn job_run có tham số; job catchUp=false không truy vấn', async () => {
    const original = pool.query.bind(pool) as (...args: unknown[]) => Promise<unknown>;
    const texts: { text: string; values: unknown[] }[] = [];
    (pool as unknown as { query: unknown }).query = (text: string, values: unknown[]) => {
      if (/job_run/.test(text) && /SELECT/i.test(text)) texts.push({ text, values });
      return original(text, values);
    };
    try {
      const { runtime } = buildReal(
        [
          job({ name: 'a' }),
          job({ name: 'b', schedule: '*/15 * * * *' }),
          job({ name: 'c', schedule: '* * * * *', catchUp: false }),
        ],
        '2026-03-09T19:30:00Z',
      );
      runtime.start();
      await runtime.whenCaughtUp();
      await runtime.stop(10_000);
    } finally {
      (pool as unknown as { query: unknown }).query = original;
    }
    expect(texts).toHaveLength(2);
    for (const entry of texts) {
      expect(entry.text).toMatch(/\$1/);
      expect(entry.text).toMatch(/\$2/);
      expect(entry.text).not.toMatch(/reconcile|'a'|'b'/);
    }
    expect(texts.map((entry) => entry.values[0])).toEqual(['a', 'b']);
  });

  it('CMP-13: job lỗi ở lần chạy bù không ghi dòng job_run, lần khởi động sau chạy bù lại và ghi', async () => {
    let calls = 0;
    const definition = job({
      name: 'reconcile',
      run: async () => {
        calls += 1;
        if (calls === 1) throw new Error('boom');
      },
    });
    const first = buildReal([definition], '2026-03-09T19:30:00Z');
    first.runtime.start();
    await first.runtime.whenCaughtUp();
    await first.runtime.stop(10_000);
    expect(await rows()).toEqual([]);

    const second = buildReal([definition], '2026-03-09T19:45:00Z');
    second.runtime.start();
    await second.runtime.whenCaughtUp();
    await second.runtime.stop(10_000);
    expect(calls).toBe(2);
    expect(await rows()).toEqual(['reconcile@2026-03-09T19:00:00.000Z']);
  });

  it('CMP-13: DST 2026-11-01 với PostgreSQL thật: mốc 02:00 EST ghi là 07:00Z', async () => {
    const { runtime } = buildReal([job({ name: 'reconcile' })], '2026-11-01T08:00:00Z', NEW_YORK);
    runtime.start();
    await runtime.whenCaughtUp();
    await runtime.stop(10_000);
    expect(await rows()).toEqual(['reconcile@2026-11-01T07:00:00.000Z']);
  });
});

describe('DEC-06: worker.ts nối chạy bù vào scheduler', () => {
  let database: TestDatabase;
  let dir: string;

  beforeAll(async () => {
    database = await createTestDatabase();
    dir = mkdtempSync(join(tmpdir(), 'catch-up-worker-'));
    const migrations = mkdtempSync(join(tmpdir(), 'catch-up-worker-migrations-'));
    copyFileSync(join(MIGRATIONS_DIR, '0009_ops.sql'), join(migrations, '0009_ops.sql'));
    const setup = createPool(database.connectionUri);
    try {
      await runMigrations(setup, { dir: migrations });
    } finally {
      await setup.end();
      rmSync(migrations, { recursive: true, force: true });
    }
  }, STARTUP_TIMEOUT_MS);

  afterAll(async () => {
    await database?.drop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  afterEach(() => vi.unstubAllEnvs());

  it('DEC-06: runtime của worker chạy bù job đã đăng ký vào JobRegistry và ghi job_run thật lúc start()', async () => {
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
    const check = createPool(database.connectionUri);
    try {
      const seen: string[] = [];
      const registry = context.get(JobRegistry);
      // Lịch hằng năm 00:00 ngày 1/1 giờ công ty: mốc gần nhất cố định theo đồng hồ tiêm vào, mốc kế còn xa nên scheduler
      // không chen thêm lượt nào trong lúc test; không sleep, không phụ thuộc giờ máy.
      registry.register(job({ name: 'wired', schedule: '0 0 1 1 *', run: async (c) => void seen.push(c.job) }));
      registry.register(job({ name: 'not-wired', schedule: '0 0 1 1 *', catchUp: false, run: async (c) => void seen.push(c.job) }));
      const runtime = workerRuntime(context, { clock: new FakeClock(Date.parse('2027-06-15T12:00:00Z')) });
      runtime.scheduler.start();
      await runtime.scheduler.whenCaughtUp();
      // stop() chờ lượt chạy bù đang chạy xong (kể cả ghi job_run).
      await runtime.scheduler.stop(10_000);
      expect(seen).toEqual(['wired']);
      const result = await check.query<{ job: string; scheduled_for: Date }>('SELECT job, scheduled_for FROM job_run');
      expect(result.rows.map((row) => `${row.job}@${row.scheduled_for.toISOString()}`)).toEqual([
        'wired@2027-01-01T05:00:00.000Z',
      ]);
    } finally {
      await check.end();
      await context.close();
    }
  });
});
