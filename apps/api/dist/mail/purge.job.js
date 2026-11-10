"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PurgeJob = void 0;
const transaction_1 = require("../db/transaction");
const thread_state_machine_1 = require("./thread-state.machine");
// SPEC-3/R-17: thư ở Trash hoặc Spam của một alias giữ tối đa 30 ngày kể từ entered_view_at của alias đó.
const RETENTION_DAYS = 30;
// DSN-1/RZ-61, RZ-62, SPEC-3/R-17, R-18: job dọn 30 ngày. Mỗi lượt chuyển thư view trash hoặc spam đã quá 30 ngày sang purged theo từng dòng
// alias_message_state (alias cùng hub tính hạn riêng, SPEC-3/AC-101, AC-102). Không chạm active hay imported (SPEC-3/AC-54). Thư purged
// trả 404 cho alias gọi theo id (SPEC-3/AC-32, do máy trạng thái). Lượt lỡ không cần bù: lượt sau quét cùng điều kiện.
class PurgeJob {
    pool;
    name = 'mail-purge';
    schedule = '*/10 * * * *';
    catchUp = false;
    constructor(pool) {
        this.pool = pool;
    }
    async run(_context) {
        await this.purge(new Date());
    }
    // Trả số thư đã chuyển sang purged. `now` truyền vào để test dùng đồng hồ giả lập.
    async purge(now) {
        const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
        const { rows: aliases } = await this.pool.query(`SELECT DISTINCT alias_id FROM alias_message_state WHERE view IN ('trash', 'spam') AND entered_view_at < $1`, [cutoff]);
        let purged = 0;
        for (const { alias_id: aliasId } of aliases) {
            purged += await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
                // Khóa lại dòng rồi kiểm lại điều kiện dưới khóa: thư có thể vừa được Restore hay Not spam (entered_view_at mới) từ lúc chọn.
                const { rows } = await (0, transaction_1.selectForUpdate)(tx, `SELECT gmail_message_id FROM alias_message_state
            WHERE alias_id = $1 AND view IN ('trash', 'spam') AND entered_view_at < $2 ORDER BY gmail_message_id`, [aliasId, cutoff]);
                if (rows.length === 0)
                    return 0;
                const results = await (0, thread_state_machine_1.applyTransitions)(tx, aliasId, rows.map((row) => row.gmail_message_id), 'expire', now);
                return results.filter((entry) => entry.result.kind === 'moved').length;
            });
        }
        return purged;
    }
}
exports.PurgeJob = PurgeJob;
