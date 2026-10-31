"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CLOSE_TIMEOUT_MS = exports.SHUTDOWN_GRACE_MS = void 0;
exports.workerRuntime = workerRuntime;
exports.runWorker = runWorker;
// Điểm vào của tiến trình worker (DSN-1/CMP-13, DEC-06). Cách gọi cố định, trên bản biên dịch CommonJS:
//   node dist/worker.js                    chạy các job theo lịch tới khi nhận SIGTERM (hoặc SIGINT)
//   node dist/worker.js <lệnh> [tham số]   chạy một lệnh worker (API-92, API-93) rồi thoát với exit code của lệnh
// Điểm vào chỉ chạy khi tệp này là module chính của tiến trình (require.main === module). Nạp theo cách khác
// (ESM, hay qua `node --import`) thì báo lỗi và exit 1 thay vì thoát 0 im lặng.
require("reflect-metadata");
const core_1 = require("@nestjs/core");
const logger_1 = require("./common/logging/logger");
const db_module_1 = require("./db/db.module");
const commands_1 = require("./jobs/commands");
const catch_up_1 = require("./jobs/catch-up");
const job_registry_1 = require("./jobs/job-registry");
const worker_module_1 = require("./worker.module");
// Giá trị do kỹ sư chọn, không lấy từ spec: thời gian chờ job đang chạy xong khi nhận SIGTERM. `docker stop` mặc định chờ
// 10 giây rồi SIGKILL, nên pipeline (TK-37) phải đặt thời gian chờ dừng của container lớn hơn tổng này và CLOSE_TIMEOUT_MS.
exports.SHUTDOWN_GRACE_MS = 30_000;
// Giá trị do kỹ sư chọn: chờ đóng pool tối đa từng này, để job treo giữ kết nối không làm tiến trình không thoát được.
exports.CLOSE_TIMEOUT_MS = 10_000;
async function bootstrapNest() {
    // abortOnError: false để lỗi dựng module (thiếu DATABASE_URL, cấu hình sai) tới được runWorker và thành exit 1 có log đã che.
    const context = await core_1.NestFactory.createApplicationContext(worker_module_1.WorkerModule, { logger: false, abortOnError: false });
    return workerRuntime(context);
}
// Scheduler được bọc để chạy bù lượt lỡ lúc khởi động (DEC-06, jobs/catch-up.ts). `clock` tiêm được để test cố định giờ.
function workerRuntime(context, options = {}) {
    const scheduler = (0, catch_up_1.withCatchUp)(context.get(job_registry_1.JobScheduler), {
        registry: context.get(job_registry_1.JobRegistry),
        lookup: new catch_up_1.PgJobRunLookup(context.get(db_module_1.PG_POOL)),
        logger: (0, logger_1.createLogger)().child({ component: 'worker' }),
        clock: options.clock,
    });
    return { scheduler, close: () => context.close() };
}
function withTimeout(task, ms) {
    let handle;
    const timeout = new Promise((resolve) => {
        handle = setTimeout(() => resolve('timeout'), ms);
    });
    return Promise.race([task.then(() => 'done'), timeout]).finally(() => clearTimeout(handle));
}
// Log chỉ mang tên lỗi (logger rút gọn Error về type/code): lỗi khởi động và đóng có thể mang chuỗi kết nối.
async function runScheduler(deps) {
    const { logger, signals } = deps;
    let runtime;
    try {
        runtime = await deps.bootstrap();
    }
    catch (error) {
        logger.error({ err: error }, 'Worker không khởi động được');
        return commands_1.EXIT_FAILURE;
    }
    let code = commands_1.EXIT_OK;
    let received = () => undefined;
    const signalled = new Promise((resolve) => (received = resolve));
    // Đăng ký trước khi start để tín hiệu đến sớm không bị mất.
    const onSignal = (signal) => () => {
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
            code = commands_1.EXIT_FAILURE;
        }
    }
    catch (error) {
        logger.error({ err: error }, 'Worker lỗi');
        code = commands_1.EXIT_FAILURE;
    }
    finally {
        signals.off('SIGTERM', onTerm);
        signals.off('SIGINT', onInt);
        try {
            if ((await withTimeout(runtime.close(), deps.closeTimeoutMs ?? exports.CLOSE_TIMEOUT_MS)) === 'timeout') {
                logger.error('Hết thời hạn chờ đóng pool');
                code = commands_1.EXIT_FAILURE;
            }
        }
        catch (error) {
            logger.error({ err: error }, 'Không đóng được pool');
            code = commands_1.EXIT_FAILURE;
        }
    }
    return code;
}
// Có tham số đầu thì đó là tên lệnh (lệnh lạ exit 2); không có thì chạy scheduler.
async function runWorker(argv, deps) {
    const [name, ...args] = argv;
    if (name !== undefined)
        return (0, commands_1.runWorkerCommand)(deps.commands, name, args, deps.io);
    return runScheduler(deps);
}
const io = {
    out: (line) => void process.stdout.write(`${line}\n`),
    err: (line) => void process.stderr.write(`${line}\n`),
};
if (typeof module !== 'undefined' && require.main === module) {
    const argv = process.argv.slice(2);
    // stdout dành cho kết quả của lệnh nên lệnh log ra stderr; scheduler log ra stdout (Docker log driver, DSN-1/DEC-14).
    const logger = (0, logger_1.createLogger)(argv.length > 0 ? { stream: process.stderr } : {}).child({ component: 'worker' });
    runWorker(argv, {
        commands: commands_1.workerCommands,
        io,
        logger,
        bootstrap: bootstrapNest,
        signals: process,
        shutdownGraceMs: exports.SHUTDOWN_GRACE_MS,
    }).then(
    // exit thay cho exitCode: job treo sau hạn chờ có thể còn giữ timer hay kết nối làm tiến trình không tự thoát.
    (code) => process.exit(code), () => {
        io.err('worker: lỗi không mong đợi');
        process.exit(commands_1.EXIT_FAILURE);
    });
}
else if (/[\\/]worker\.[cm]?[jt]s$/.test(process.argv[1] ?? '')) {
    // Được chạy trực tiếp nhưng không ở dạng CommonJS (ví dụ ESM): không có require.main nên không chạy được.
    io.err('worker: phải chạy bằng CommonJS: node dist/worker.js [lệnh] [tham số]');
    process.exitCode = commands_1.EXIT_FAILURE;
}
