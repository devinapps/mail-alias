"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JobScheduler = exports.systemClock = exports.JobRegistry = void 0;
exports.scheduleTimezone = scheduleTimezone;
exports.nextMark = nextMark;
const croner_1 = require("croner");
// DSN-1/CMP-13, DEC-06: registry job theo lịch cron trong tiến trình worker. Chạy bù lúc khởi động nằm ở catch-up.ts (dùng
// JobScheduler.launch), không ở đây.
const JOB_NAME = /^[a-z][a-z0-9-]{0,63}$/;
// setTimeout của Node đổi delay lớn hơn 2^31 - 1 ms thành 1 ms; delay dài hơn được chia thành nhiều đoạn.
const MAX_TIMER_MS = 2 ** 31 - 1;
// Biểu thức không hợp lệ hoặc không bao giờ đến hạn thì croner ném lỗi hoặc trả null.
function parseSchedule(schedule, timezone) {
    if (typeof schedule !== 'string' || schedule.trim().split(/\s+/).length !== 5) {
        throw new Error('Lịch job phải là biểu thức cron 5 trường (phút giờ ngày tháng thứ)');
    }
    try {
        const cron = new croner_1.Cron(schedule, timezone ? { timezone } : {});
        if (cron.nextRun() === null)
            throw new Error('never');
        return cron;
    }
    catch {
        throw new Error(`Lịch job không hợp lệ: ${schedule}`);
    }
}
class JobRegistry {
    jobs = [];
    sealed = false;
    // Scheduler.start() niêm phong registry: job đăng ký sau đó sẽ không bao giờ chạy, nên từ chối thay vì nhận im lặng.
    seal() {
        this.sealed = true;
    }
    register(job) {
        if (this.sealed)
            throw new Error('Không đăng ký thêm job được sau khi scheduler đã start');
        if (typeof job.name !== 'string' || !JOB_NAME.test(job.name)) {
            throw new Error('Tên job phải khớp [a-z][a-z0-9-]{0,63}');
        }
        if (this.jobs.some((existing) => existing.name === job.name)) {
            throw new Error(`Job đã đăng ký: ${job.name}`);
        }
        parseSchedule(job.schedule);
        if (typeof job.catchUp !== 'boolean')
            throw new Error(`Job ${job.name}: catchUp phải là boolean`);
        if (typeof job.run !== 'function')
            throw new Error(`Job ${job.name}: run phải là hàm`);
        this.jobs.push(job);
    }
    list() {
        return [...this.jobs];
    }
}
exports.JobRegistry = JobRegistry;
// Múi giờ tính mốc của một lịch. croner bỏ qua giờ lặp khi lùi giờ DST, nên lịch chu kỳ ngắn tính theo giờ địa phương sẽ
// hở (ví dụ `*/15` ở America/New_York hở 75 phút, `0 * * * *` hở 120 phút). Vì vậy lịch dưới một ngày (trường giờ là `*`
// hoặc `*/n`) tính theo UTC, không có DST; lịch có giờ cố định (hằng ngày như `0 2 * * *`) tính theo múi giờ công ty,
// vì nghĩa của nó là giờ trên đồng hồ công ty (SPEC-4/T-10). Lịch giờ cố định vào giờ không tồn tại (tiến giờ) hay lặp
// (lùi giờ) vẫn chạy đúng một lần mỗi ngày. Lịch `0 * * * *` ở múi giờ lệch nửa giờ (ví dụ Asia/Kolkata) rơi vào phút 30
// giờ địa phương; chu kỳ vẫn đúng một giờ.
function scheduleTimezone(schedule, companyTimezone) {
    const hour = schedule.trim().split(/\s+/)[1];
    return hour === '*' || /^\*\/\d+$/.test(hour) ? 'UTC' : companyTimezone;
}
// Mốc lịch đầu tiên sau `after` (chặt: đúng mốc thì lấy mốc kế), theo múi giờ IANA `timezone`.
function nextMark(schedule, timezone, after) {
    const mark = parseSchedule(schedule, timezone).nextRun(after);
    if (mark === null)
        throw new Error(`Lịch job không còn mốc nào: ${schedule}`);
    return mark;
}
exports.systemClock = {
    now: () => new Date(),
    setTimer: (callback, delayMs) => {
        const handle = setTimeout(callback, delayMs);
        return () => clearTimeout(handle);
    },
};
// Không có hạn thời gian cho mỗi lượt chạy: scheduler không hủy job chạy lâu (job treo chỉ khiến các mốc kế của chính nó
// bị bỏ qua và log). Job tự đặt timeout cho mọi lời gọi ra ngoài (mạng, DB) của mình.
class JobScheduler {
    timezone;
    registry;
    runs;
    logger;
    clock;
    timers = new Set();
    running = new Map();
    started = false;
    stopped = false;
    constructor(options) {
        this.timezone = options.timezone;
        this.registry = options.registry;
        this.runs = options.runs;
        this.logger = options.logger;
        this.clock = options.clock ?? exports.systemClock;
    }
    // Lấy ảnh chụp registry lúc này; job đăng ký sau start không chạy.
    start() {
        if (this.started)
            throw new Error('Scheduler đã khởi động');
        this.started = true;
        this.registry.seal();
        for (const job of this.registry.list()) {
            this.wait(job, this.markAfter(job, this.clock.now()));
        }
    }
    // Dừng nhận mốc mới, chờ job đang chạy xong tối đa graceMs. Job chạy xong trong hạn vẫn được ghi job_run.
    async stop(graceMs) {
        this.stopped = true;
        for (const cancel of this.timers)
            cancel();
        this.timers.clear();
        if (this.running.size === 0)
            return { timedOut: false, running: [] };
        let cancelGrace = () => undefined;
        const expired = new Promise((resolve) => {
            cancelGrace = this.clock.setTimer(() => resolve('timeout'), graceMs);
        });
        const finished = Promise.all(this.running.values()).then(() => 'done');
        const outcome = await Promise.race([finished, expired]);
        cancelGrace();
        return outcome === 'done' ? { timedOut: false, running: [] } : { timedOut: true, running: [...this.running.keys()] };
    }
    // Đợi tới mốc; delay vượt giới hạn timer thì chia đoạn và kiểm lại giờ khi timer bắn.
    wait(job, mark) {
        const delay = Math.max(0, mark.getTime() - this.clock.now().getTime());
        const cancel = this.clock.setTimer(() => {
            this.timers.delete(cancel);
            if (this.clock.now().getTime() < mark.getTime())
                this.wait(job, mark);
            else
                this.due(job, mark);
        }, Math.min(delay, MAX_TIMER_MS));
        this.timers.add(cancel);
    }
    markAfter(job, after) {
        return nextMark(job.schedule, scheduleTimezone(job.schedule, this.timezone), after);
    }
    due(job, mark) {
        // Hẹn mốc kế trước khi chạy để một lỗi bên dưới không làm job ngừng theo lịch.
        // Callback của timer không được ném (lỗi không bắt sẽ làm sập cả worker): tính mốc kế lỗi thì log, lượt này vẫn chạy
        // nhưng lịch của job dừng ở đây.
        try {
            const now = this.clock.now();
            let next = this.markAfter(job, mark);
            if (next.getTime() < now.getTime()) {
                // Timer trễ cả chu kỳ: bỏ các mốc đã lỡ thay vì chạy dồn (chạy bù là việc của TK-26 lúc khởi động).
                next = this.markAfter(job, now);
                this.logger.warn({ job: job.name, scheduledFor: mark.toISOString(), resumeAt: next.toISOString() }, 'Job bỏ qua các mốc lịch đã lỡ do timer trễ');
            }
            this.wait(job, next);
        }
        catch (error) {
            this.logger.error({ job: job.name, scheduledFor: mark.toISOString(), err: error }, 'Không tính được mốc lịch kế tiếp, job dừng theo lịch');
        }
        if (this.launch(job, mark) === 'busy') {
            this.logger.warn({ job: job.name, scheduledFor: mark.toISOString() }, 'Job còn đang chạy, bỏ qua mốc lịch này');
        }
    }
    // Bắt đầu một lượt của job cho mốc `scheduledFor`, như một lượt theo lịch: cùng đường execute (lỗi chỉ log, ghi job_run
    // sau khi xong) và cùng bảng `running`, nên không bao giờ có hai lượt của một job chạy chồng nhau và stop() chờ lượt này.
    // Chạy bù lúc khởi động (catch-up.ts, DEC-06) dùng đây. 'busy': job đang chạy; 'stopped': scheduler đã nhận lệnh dừng.
    launch(job, scheduledFor) {
        if (this.stopped)
            return 'stopped';
        if (this.running.has(job.name))
            return 'busy';
        const execution = this.execute(job, scheduledFor).finally(() => this.running.delete(job.name));
        this.running.set(job.name, execution);
        return 'started';
    }
    // Không bao giờ reject: lỗi của job hay của việc ghi job_run chỉ được log, và log chỉ mang tên job và mốc lịch
    // (logger rút gọn Error về type/code, không có message).
    async execute(job, scheduledFor) {
        const logger = this.logger.child({ job: job.name });
        try {
            await job.run({ job: job.name, scheduledFor, logger });
        }
        catch (error) {
            // Job lỗi thì không ghi job_run: lượt đó chưa chạy xong, nên chạy bù lúc khởi động (DEC-06) còn thấy là chưa chạy.
            logger.error({ scheduledFor: scheduledFor.toISOString(), err: error }, 'Job lỗi');
            return;
        }
        try {
            await this.runs.record(job.name, scheduledFor);
        }
        catch (error) {
            logger.error({ scheduledFor: scheduledFor.toISOString(), err: error }, 'Không ghi được job_run');
        }
    }
}
exports.JobScheduler = JobScheduler;
