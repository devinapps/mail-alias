"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PgJobRunLookup = void 0;
exports.catchUpMissed = catchUpMissed;
exports.withCatchUp = withCatchUp;
const job_registry_1 = require("./job-registry");
const schedule_1 = require("./schedule");
// job_run không có chỉ mục (migration 0009): mỗi job một truy vấn lúc khởi động, quét bảng nhỏ (một dòng mỗi lượt đã chạy).
// Tên job và mốc là tham số; hạn thời gian là statement_timeout và connectionTimeoutMillis của pool (db/pool.ts).
class PgJobRunLookup {
    pool;
    constructor(pool) {
        this.pool = pool;
    }
    async has(job, scheduledFor) {
        const result = await this.pool.query('SELECT EXISTS (SELECT 1 FROM job_run WHERE job = $1 AND scheduled_for = $2) AS found', [job, scheduledFor]);
        return result.rows[0]?.found === true;
    }
}
exports.PgJobRunLookup = PgJobRunLookup;
// Không bao giờ reject: lỗi của một job (tính mốc, tra job_run) chỉ được log, các job khác vẫn được xét. Log chỉ mang tên
// job và mốc (logger rút gọn Error về type/code, không có message).
async function catchUpMissed(options, now) {
    const { scheduler, lookup, logger } = options;
    await Promise.all(options.registry.list().map(async (job) => {
        if (job.catchUp !== true)
            return;
        try {
            const mark = (0, schedule_1.previousMark)(job.schedule, scheduler.timezone, now);
            if (mark === null)
                return;
            // SPEC: "chưa có dòng job_run" cho đúng mốc gần nhất; mốc cũ hơn không xét.
            if (await lookup.has(job.name, mark))
                return;
            const outcome = scheduler.launch(job, mark);
            const scheduledFor = mark.toISOString();
            if (outcome === 'started')
                logger.info({ job: job.name, scheduledFor }, 'Chạy bù mốc lịch đã lỡ');
            else if (outcome === 'busy')
                logger.warn({ job: job.name, scheduledFor }, 'Job đang chạy, bỏ qua chạy bù');
        }
        catch (error) {
            logger.error({ job: job.name, err: error }, 'Không chạy bù được job');
        }
    }));
}
// Bọc JobScheduler: start() khởi động scheduler (đồng bộ, như trước) rồi chạy bù song song. `now` lấy sau khi scheduler
// đã hẹn mốc kế: mốc gần nhất <= now; một mốc rơi giữa hai lần đọc giờ (vài micro giây) có thể do cả hai đường cùng bắt
// đầu, và JobScheduler.launch từ chối lượt thứ hai nếu job còn đang chạy.
function withCatchUp(scheduler, options) {
    const clock = options.clock ?? job_registry_1.systemClock;
    let pending = Promise.resolve();
    return {
        start() {
            scheduler.start();
            pending = catchUpMissed({ ...options, scheduler }, clock.now());
        },
        stop: (graceMs) => scheduler.stop(graceMs),
        whenCaughtUp: () => pending,
    };
}
