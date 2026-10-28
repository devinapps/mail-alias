import { Cron } from 'croner';
import type { Logger } from 'pino';

// DSN-1/CMP-13, DEC-06: registry job theo lịch cron trong tiến trình worker. Chạy bù lúc khởi động nằm ở catch-up.ts (dùng
// JobScheduler.launch), không ở đây.

const JOB_NAME = /^[a-z][a-z0-9-]{0,63}$/;
// setTimeout của Node đổi delay lớn hơn 2^31 - 1 ms thành 1 ms; delay dài hơn được chia thành nhiều đoạn.
const MAX_TIMER_MS = 2 ** 31 - 1;

export interface JobContext {
  readonly job: string;
  // Mốc lịch của lượt này (không phải giờ chạy thực); là giá trị ghi vào job_run.scheduled_for.
  readonly scheduledFor: Date;
  readonly logger: Logger;
}

export interface JobDefinition {
  readonly name: string;
  // Biểu thức cron 5 trường, tính theo múi giờ công ty của scheduler (`0 2 * * *` là 02:00 giờ công ty).
  readonly schedule: string;
  // Có chạy bù lượt lỡ lúc khởi động không (DEC-06; catch-up.ts đọc, scheduler thì không).
  readonly catchUp: boolean;
  run(context: JobContext): Promise<void>;
}

// Biểu thức không hợp lệ hoặc không bao giờ đến hạn thì croner ném lỗi hoặc trả null.
function parseSchedule(schedule: string, timezone?: string): Cron {
  if (typeof schedule !== 'string' || schedule.trim().split(/\s+/).length !== 5) {
    throw new Error('Lịch job phải là biểu thức cron 5 trường (phút giờ ngày tháng thứ)');
  }
  try {
    const cron = new Cron(schedule, timezone ? { timezone } : {});
    if (cron.nextRun() === null) throw new Error('never');
    return cron;
  } catch {
    throw new Error(`Lịch job không hợp lệ: ${schedule}`);
  }
}

export class JobRegistry {
  private readonly jobs: JobDefinition[] = [];
  private sealed = false;

  // Scheduler.start() niêm phong registry: job đăng ký sau đó sẽ không bao giờ chạy, nên từ chối thay vì nhận im lặng.
  seal(): void {
    this.sealed = true;
  }

  register(job: JobDefinition): void {
    if (this.sealed) throw new Error('Không đăng ký thêm job được sau khi scheduler đã start');
    if (typeof job.name !== 'string' || !JOB_NAME.test(job.name)) {
      throw new Error('Tên job phải khớp [a-z][a-z0-9-]{0,63}');
    }
    if (this.jobs.some((existing) => existing.name === job.name)) {
      throw new Error(`Job đã đăng ký: ${job.name}`);
    }
    parseSchedule(job.schedule);
    if (typeof job.catchUp !== 'boolean') throw new Error(`Job ${job.name}: catchUp phải là boolean`);
    if (typeof job.run !== 'function') throw new Error(`Job ${job.name}: run phải là hàm`);
    this.jobs.push(job);
  }

  list(): readonly JobDefinition[] {
    return [...this.jobs];
  }
}

// Múi giờ tính mốc của một lịch. croner bỏ qua giờ lặp khi lùi giờ DST, nên lịch chu kỳ ngắn tính theo giờ địa phương sẽ
// hở (ví dụ `*/15` ở America/New_York hở 75 phút, `0 * * * *` hở 120 phút). Vì vậy lịch dưới một ngày (trường giờ là `*`
// hoặc `*/n`) tính theo UTC, không có DST; lịch có giờ cố định (hằng ngày như `0 2 * * *`) tính theo múi giờ công ty,
// vì nghĩa của nó là giờ trên đồng hồ công ty (SPEC-4/T-10). Lịch giờ cố định vào giờ không tồn tại (tiến giờ) hay lặp
// (lùi giờ) vẫn chạy đúng một lần mỗi ngày. Lịch `0 * * * *` ở múi giờ lệch nửa giờ (ví dụ Asia/Kolkata) rơi vào phút 30
// giờ địa phương; chu kỳ vẫn đúng một giờ.
export function scheduleTimezone(schedule: string, companyTimezone: string): string {
  const hour = schedule.trim().split(/\s+/)[1];
  return hour === '*' || /^\*\/\d+$/.test(hour) ? 'UTC' : companyTimezone;
}

// Mốc lịch đầu tiên sau `after` (chặt: đúng mốc thì lấy mốc kế), theo múi giờ IANA `timezone`.
export function nextMark(schedule: string, timezone: string, after: Date): Date {
  const mark = parseSchedule(schedule, timezone).nextRun(after);
  if (mark === null) throw new Error(`Lịch job không còn mốc nào: ${schedule}`);
  return mark;
}

// Đồng hồ và timer tiêm được để test không sleep thật.
export interface Clock {
  now(): Date;
  // Trả hàm hủy timer.
  setTimer(callback: () => void, delayMs: number): () => void;
}

export const systemClock: Clock = {
  now: () => new Date(),
  setTimer: (callback, delayMs) => {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};

export interface JobRunRecorder {
  record(job: string, scheduledFor: Date): Promise<void>;
}

export interface StopResult {
  // true khi hết hạn chờ mà vẫn còn job chạy.
  readonly timedOut: boolean;
  readonly running: string[];
}

export interface JobSchedulerOptions {
  registry: JobRegistry;
  runs: JobRunRecorder;
  // Múi giờ công ty (company.timezone của cấu hình, SPEC-4/T-10).
  timezone: string;
  logger: Logger;
  clock?: Clock;
}

// Không có hạn thời gian cho mỗi lượt chạy: scheduler không hủy job chạy lâu (job treo chỉ khiến các mốc kế của chính nó
// bị bỏ qua và log). Job tự đặt timeout cho mọi lời gọi ra ngoài (mạng, DB) của mình.
export class JobScheduler {
  readonly timezone: string;
  private readonly registry: JobRegistry;
  private readonly runs: JobRunRecorder;
  private readonly logger: Logger;
  private readonly clock: Clock;
  private readonly timers = new Set<() => void>();
  private readonly running = new Map<string, Promise<void>>();
  private started = false;
  private stopped = false;

  constructor(options: JobSchedulerOptions) {
    this.timezone = options.timezone;
    this.registry = options.registry;
    this.runs = options.runs;
    this.logger = options.logger;
    this.clock = options.clock ?? systemClock;
  }

  // Lấy ảnh chụp registry lúc này; job đăng ký sau start không chạy.
  start(): void {
    if (this.started) throw new Error('Scheduler đã khởi động');
    this.started = true;
    this.registry.seal();
    for (const job of this.registry.list()) {
      this.wait(job, this.markAfter(job, this.clock.now()));
    }
  }

  // Dừng nhận mốc mới, chờ job đang chạy xong tối đa graceMs. Job chạy xong trong hạn vẫn được ghi job_run.
  async stop(graceMs: number): Promise<StopResult> {
    this.stopped = true;
    for (const cancel of this.timers) cancel();
    this.timers.clear();
    if (this.running.size === 0) return { timedOut: false, running: [] };

    let cancelGrace: () => void = () => undefined;
    const expired = new Promise<'timeout'>((resolve) => {
      cancelGrace = this.clock.setTimer(() => resolve('timeout'), graceMs);
    });
    const finished = Promise.all(this.running.values()).then(() => 'done' as const);
    const outcome = await Promise.race([finished, expired]);
    cancelGrace();
    return outcome === 'done' ? { timedOut: false, running: [] } : { timedOut: true, running: [...this.running.keys()] };
  }

  // Đợi tới mốc; delay vượt giới hạn timer thì chia đoạn và kiểm lại giờ khi timer bắn.
  private wait(job: JobDefinition, mark: Date): void {
    const delay = Math.max(0, mark.getTime() - this.clock.now().getTime());
    const cancel = this.clock.setTimer(
      () => {
        this.timers.delete(cancel);
        if (this.clock.now().getTime() < mark.getTime()) this.wait(job, mark);
        else this.due(job, mark);
      },
      Math.min(delay, MAX_TIMER_MS),
    );
    this.timers.add(cancel);
  }

  private markAfter(job: JobDefinition, after: Date): Date {
    return nextMark(job.schedule, scheduleTimezone(job.schedule, this.timezone), after);
  }

  private due(job: JobDefinition, mark: Date): void {
    // Hẹn mốc kế trước khi chạy để một lỗi bên dưới không làm job ngừng theo lịch.
    // Callback của timer không được ném (lỗi không bắt sẽ làm sập cả worker): tính mốc kế lỗi thì log, lượt này vẫn chạy
    // nhưng lịch của job dừng ở đây.
    try {
      const now = this.clock.now();
      let next = this.markAfter(job, mark);
      if (next.getTime() < now.getTime()) {
        // Timer trễ cả chu kỳ: bỏ các mốc đã lỡ thay vì chạy dồn (chạy bù là việc của TK-26 lúc khởi động).
        next = this.markAfter(job, now);
        this.logger.warn(
          { job: job.name, scheduledFor: mark.toISOString(), resumeAt: next.toISOString() },
          'Job bỏ qua các mốc lịch đã lỡ do timer trễ',
        );
      }
      this.wait(job, next);
    } catch (error) {
      this.logger.error({ job: job.name, scheduledFor: mark.toISOString(), err: error }, 'Không tính được mốc lịch kế tiếp, job dừng theo lịch');
    }

    if (this.launch(job, mark) === 'busy') {
      this.logger.warn({ job: job.name, scheduledFor: mark.toISOString() }, 'Job còn đang chạy, bỏ qua mốc lịch này');
    }
  }

  // Bắt đầu một lượt của job cho mốc `scheduledFor`, như một lượt theo lịch: cùng đường execute (lỗi chỉ log, ghi job_run
  // sau khi xong) và cùng bảng `running`, nên không bao giờ có hai lượt của một job chạy chồng nhau và stop() chờ lượt này.
  // Chạy bù lúc khởi động (catch-up.ts, DEC-06) dùng đây. 'busy': job đang chạy; 'stopped': scheduler đã nhận lệnh dừng.
  launch(job: JobDefinition, scheduledFor: Date): 'started' | 'busy' | 'stopped' {
    if (this.stopped) return 'stopped';
    if (this.running.has(job.name)) return 'busy';
    const execution = this.execute(job, scheduledFor).finally(() => this.running.delete(job.name));
    this.running.set(job.name, execution);
    return 'started';
  }

  // Không bao giờ reject: lỗi của job hay của việc ghi job_run chỉ được log, và log chỉ mang tên job và mốc lịch
  // (logger rút gọn Error về type/code, không có message).
  private async execute(job: JobDefinition, scheduledFor: Date): Promise<void> {
    const logger = this.logger.child({ job: job.name });
    try {
      await job.run({ job: job.name, scheduledFor, logger });
    } catch (error) {
      // Job lỗi thì không ghi job_run: lượt đó chưa chạy xong, nên chạy bù lúc khởi động (DEC-06) còn thấy là chưa chạy.
      logger.error({ scheduledFor: scheduledFor.toISOString(), err: error }, 'Job lỗi');
      return;
    }
    try {
      await this.runs.record(job.name, scheduledFor);
    } catch (error) {
      logger.error({ scheduledFor: scheduledFor.toISOString(), err: error }, 'Không ghi được job_run');
    }
  }
}
