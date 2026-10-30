// Điểm vào của tiến trình worker (DSN-1/CMP-13, DEC-06). Cách gọi cố định, trên bản biên dịch CommonJS:
//   node dist/worker.js                    chạy các job theo lịch tới khi nhận SIGTERM (hoặc SIGINT)
//   node dist/worker.js <lệnh> [tham số]   chạy một lệnh worker (API-92, API-93) rồi thoát với exit code của lệnh
// Điểm vào chỉ chạy khi tệp này là module chính của tiến trình (require.main === module). Nạp theo cách khác
// (ESM, hay qua `node --import`) thì báo lỗi và exit 1 thay vì thoát 0 im lặng.
import 'reflect-metadata';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Logger } from 'pino';
import { createLogger } from './common/logging/logger';
import { PG_POOL } from './db/db.module';
import {
  EXIT_FAILURE,
  EXIT_OK,
  type WorkerCommand,
  type WorkerCommandIo,
  runWorkerCommand,
  workerCommands,
} from './jobs/commands';
import { type CatchUpRuntime, PgJobRunLookup, withCatchUp } from './jobs/catch-up';
import { type Clock, JobRegistry, JobScheduler, type StopResult } from './jobs/job-registry';
import { WorkerModule } from './worker.module';

// Giá trị do kỹ sư chọn, không lấy từ spec: thời gian chờ job đang chạy xong khi nhận SIGTERM. `docker stop` mặc định chờ
// 10 giây rồi SIGKILL, nên pipeline (TK-37) phải đặt thời gian chờ dừng của container lớn hơn tổng này và CLOSE_TIMEOUT_MS.
export const SHUTDOWN_GRACE_MS = 30_000;
// Giá trị do kỹ sư chọn: chờ đóng pool tối đa từng này, để job treo giữ kết nối không làm tiến trình không thoát được.
export const CLOSE_TIMEOUT_MS = 10_000;

export interface WorkerRuntime {
  readonly scheduler: { start(): void; stop(graceMs: number): Promise<StopResult> };
  // Đóng pool và mọi thứ còn mở.
  close(): Promise<void>;
}

export interface WorkerDeps {
  commands: readonly WorkerCommand[];
  io: WorkerCommandIo;
  logger: Logger;
  bootstrap(): Promise<WorkerRuntime>;
  signals: Pick<NodeJS.EventEmitter, 'once' | 'off'>;
  shutdownGraceMs: number;
  closeTimeoutMs?: number;
}

async function bootstrapNest(): Promise<WorkerRuntime> {
  // abortOnError: false để lỗi dựng module (thiếu DATABASE_URL, cấu hình sai) tới được runWorker và thành exit 1 có log đã che.
  const context = await NestFactory.createApplicationContext(WorkerModule, { logger: false, abortOnError: false });
  return workerRuntime(context);
}

// Scheduler được bọc để chạy bù lượt lỡ lúc khởi động (DEC-06, jobs/catch-up.ts). `clock` tiêm được để test cố định giờ.
export function workerRuntime(
  context: Pick<INestApplicationContext, 'get' | 'close'>,
  options: { clock?: Clock } = {},
): WorkerRuntime & { readonly scheduler: CatchUpRuntime } {
  const scheduler = withCatchUp(context.get(JobScheduler), {
    registry: context.get(JobRegistry),
    lookup: new PgJobRunLookup(context.get(PG_POOL)),
    logger: createLogger().child({ component: 'worker' }),
    clock: options.clock,
  });
  return { scheduler, close: () => context.close() };
}

function withTimeout(task: Promise<void>, ms: number): Promise<'done' | 'timeout'> {
  let handle: NodeJS.Timeout | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    handle = setTimeout(() => resolve('timeout'), ms);
  });
  return Promise.race([task.then(() => 'done' as const), timeout]).finally(() => clearTimeout(handle));
}

// Log chỉ mang tên lỗi (logger rút gọn Error về type/code): lỗi khởi động và đóng có thể mang chuỗi kết nối.
async function runScheduler(deps: WorkerDeps): Promise<number> {
  const { logger, signals } = deps;
  let runtime: WorkerRuntime;
  try {
    runtime = await deps.bootstrap();
  } catch (error) {
    logger.error({ err: error }, 'Worker không khởi động được');
    return EXIT_FAILURE;
  }

  let code = EXIT_OK;
  let received: () => void = () => undefined;
  const signalled = new Promise<void>((resolve) => (received = resolve));
  // Đăng ký trước khi start để tín hiệu đến sớm không bị mất.
  const onSignal = (signal: string) => () => {
    logger.info({ signal }, 'Worker nhận tín hiệu dừng');
    received();
  };
  const onTerm = onSignal('SIGTERM');
  const onInt = onSignal('SIGINT');
  signals.once('SIGTERM', onTerm);
  signals.once('SIGINT', onInt);
  try {
    runtime.scheduler.start();
    logger.info('Worker đã khởi động');
    await signalled;
    const result = await runtime.scheduler.stop(deps.shutdownGraceMs);
    if (result.timedOut) {
      logger.error({ running: result.running }, 'Hết thời hạn chờ, vẫn còn job đang chạy');
      code = EXIT_FAILURE;
    }
  } catch (error) {
    logger.error({ err: error }, 'Worker lỗi');
    code = EXIT_FAILURE;
  } finally {
    signals.off('SIGTERM', onTerm);
    signals.off('SIGINT', onInt);
    try {
      if ((await withTimeout(runtime.close(), deps.closeTimeoutMs ?? CLOSE_TIMEOUT_MS)) === 'timeout') {
        logger.error('Hết thời hạn chờ đóng pool');
        code = EXIT_FAILURE;
      }
    } catch (error) {
      logger.error({ err: error }, 'Không đóng được pool');
      code = EXIT_FAILURE;
    }
  }
  return code;
}

// Có tham số đầu thì đó là tên lệnh (lệnh lạ exit 2); không có thì chạy scheduler.
export async function runWorker(argv: readonly string[], deps: WorkerDeps): Promise<number> {
  const [name, ...args] = argv;
  if (name !== undefined) return runWorkerCommand(deps.commands, name, args, deps.io);
  return runScheduler(deps);
}

const io: WorkerCommandIo = {
  out: (line) => void process.stdout.write(`${line}\n`),
  err: (line) => void process.stderr.write(`${line}\n`),
};

if (typeof module !== 'undefined' && require.main === module) {
  const argv = process.argv.slice(2);
  // stdout dành cho kết quả của lệnh nên lệnh log ra stderr; scheduler log ra stdout (Docker log driver, DSN-1/DEC-14).
  const logger = createLogger(argv.length > 0 ? { stream: process.stderr } : {}).child({ component: 'worker' });
  runWorker(argv, {
    commands: workerCommands,
    io,
    logger,
    bootstrap: bootstrapNest,
    signals: process,
    shutdownGraceMs: SHUTDOWN_GRACE_MS,
  }).then(
    // exit thay cho exitCode: job treo sau hạn chờ có thể còn giữ timer hay kết nối làm tiến trình không tự thoát.
    (code) => process.exit(code),
    () => {
      io.err('worker: lỗi không mong đợi');
      process.exit(EXIT_FAILURE);
    },
  );
} else if (/[\\/]worker\.[cm]?[jt]s$/.test(process.argv[1] ?? '')) {
  // Được chạy trực tiếp nhưng không ở dạng CommonJS (ví dụ ESM): không có require.main nên không chạy được.
  io.err('worker: phải chạy bằng CommonJS: node dist/worker.js [lệnh] [tham số]');
  process.exitCode = EXIT_FAILURE;
}
