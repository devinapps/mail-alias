import type { Pool } from 'pg';
import type { Logger } from 'pino';
import { type Clock, type JobRegistry, type JobScheduler, type StopResult, systemClock } from './job-registry';
import { previousMark } from './schedule';

// DSN-1/CMP-13, DEC-06: chạy bù lúc khởi động. Với mỗi job đăng ký `catchUp === true`, mốc lịch gần nhất đã qua mà chưa có
// dòng job_run (job, scheduled_for = mốc) thì chạy đúng một lượt; các mốc lỡ cũ hơn không chạy dồn. Job `catchUp === false`
// (job đo CPU và bộ nhớ, RZ-100) bị bỏ qua, kể cả không truy vấn job_run.
//
// Lựa chọn của người làm (spec không chốt): chạy bù SONG SONG với scheduler thay vì chặn start() tới khi xong, vì một job
// chạy bù treo hay chạy lâu (đối soát) không được làm mọi job khác mất lịch; scheduler và chạy bù dùng chung bảng `running`
// của JobScheduler.launch nên không bao giờ có hai lượt của một job chạy chồng nhau (mốc gần nhất đang chạy thì bỏ), và
// stop() chờ cả lượt chạy bù. Lượt chạy bù đi đúng đường của lượt theo lịch (job lỗi thì không ghi job_run, đúng như
// TK-25, nên lần khởi động sau còn thấy mốc đó chưa chạy).
//
// KHÔNG bảo vệ trước hai tiến trình worker cùng chạy: job_run không có UNIQUE (migration 0009) nên hai worker cùng khởi
// động đều thấy "chưa có dòng" và cùng chạy bù một mốc (đối soát INSERT reconciliation_item và nhắc sự cố sẽ lặp). Muốn an
// toàn thì cần migration UNIQUE (job, scheduled_for) và cách INSERT-claim trước khi chạy. Hiện Compose chạy đúng một worker
// và deploy dừng container cũ (tối đa 60 giây) trước khi chạy container mới nên chưa có hai worker song song. Chỉ mục
// (job, scheduled_for) cũng hoãn tới khi bảng đủ lớn để cần (mỗi lượt đã chạy một dòng, mỗi job một truy vấn lúc khởi động).

// Có dòng job_run cho (job, mốc) chưa.
export interface JobRunLookup {
  has(job: string, scheduledFor: Date): Promise<boolean>;
}

// job_run không có chỉ mục (migration 0009): mỗi job một truy vấn lúc khởi động, quét bảng nhỏ (một dòng mỗi lượt đã chạy).
// Tên job và mốc là tham số; hạn thời gian là statement_timeout và connectionTimeoutMillis của pool (db/pool.ts).
export class PgJobRunLookup implements JobRunLookup {
  constructor(private readonly pool: Pick<Pool, 'query'>) {}

  async has(job: string, scheduledFor: Date): Promise<boolean> {
    const result = await this.pool.query<{ found: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM job_run WHERE job = $1 AND scheduled_for = $2) AS found',
      [job, scheduledFor],
    );
    return result.rows[0]?.found === true;
  }
}

export interface CatchUpOptions {
  registry: Pick<JobRegistry, 'list'>;
  scheduler: Pick<JobScheduler, 'timezone' | 'launch'>;
  lookup: JobRunLookup;
  logger: Logger;
}

// Không bao giờ reject: lỗi của một job (tính mốc, tra job_run) chỉ được log, các job khác vẫn được xét. Log chỉ mang tên
// job và mốc (logger rút gọn Error về type/code, không có message).
export async function catchUpMissed(options: CatchUpOptions, now: Date): Promise<void> {
  const { scheduler, lookup, logger } = options;
  await Promise.all(
    options.registry.list().map(async (job) => {
      if (job.catchUp !== true) return;
      try {
        const mark = previousMark(job.schedule, scheduler.timezone, now);
        if (mark === null) return;
        // SPEC: "chưa có dòng job_run" cho đúng mốc gần nhất; mốc cũ hơn không xét.
        if (await lookup.has(job.name, mark)) return;
        const outcome = scheduler.launch(job, mark);
        const scheduledFor = mark.toISOString();
        if (outcome === 'started') logger.info({ job: job.name, scheduledFor }, 'Chạy bù mốc lịch đã lỡ');
        else if (outcome === 'busy') logger.warn({ job: job.name, scheduledFor }, 'Job đang chạy, bỏ qua chạy bù');
      } catch (error) {
        logger.error({ job: job.name, err: error }, 'Không chạy bù được job');
      }
    }),
  );
}

export interface CatchUpRuntime {
  start(): void;
  stop(graceMs: number): Promise<StopResult>;
  // Xong khi mọi job đã được xét và các lượt chạy bù đã bắt đầu (không chờ các lượt đó chạy xong; stop() chờ).
  whenCaughtUp(): Promise<void>;
}

export interface WithCatchUpOptions extends Omit<CatchUpOptions, 'scheduler'> {
  clock?: Clock;
}

// Bọc JobScheduler: start() khởi động scheduler (đồng bộ, như trước) rồi chạy bù song song. `now` lấy sau khi scheduler
// đã hẹn mốc kế: mốc gần nhất <= now; một mốc rơi giữa hai lần đọc giờ (vài micro giây) có thể do cả hai đường cùng bắt
// đầu, và JobScheduler.launch từ chối lượt thứ hai nếu job còn đang chạy.
export function withCatchUp(scheduler: JobScheduler, options: WithCatchUpOptions): CatchUpRuntime {
  const clock = options.clock ?? systemClock;
  let pending: Promise<void> = Promise.resolve();
  return {
    start() {
      scheduler.start();
      pending = catchUpMissed({ ...options, scheduler }, clock.now());
    },
    stop: (graceMs) => scheduler.stop(graceMs),
    whenCaughtUp: () => pending,
  };
}
