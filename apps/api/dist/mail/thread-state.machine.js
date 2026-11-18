"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.transition = transition;
exports.applyTransitions = applyTransitions;
const transaction_1 = require("../db/transaction");
const refused = { kind: 'refused' };
const moveTo = (view, viewBeforeTrash = null) => ({
    kind: 'moved',
    to: { view, viewBeforeTrash },
});
// Alias gọi (xóa, Restore, Not spam, về Inbox) vào thư purged: "not found" (SPEC-3/AC-32); hết 30 ngày và việc chép: refused.
const ALIAS_EVENTS = new Set(['delete', 'restore', 'notSpam', 'moveToInbox']);
// SPEC-3/R-17, R-18, R-26: mọi ô của lưới "refused" không đổi gì; Imported không bị dọn (SPEC-3/AC-54) và không xóa trực tiếp (SPEC-3/AC-66).
function transition(current, event) {
    switch (current.view) {
        case 'active':
            if (event === 'delete')
                return moveTo('trash', 'active'); // X-01
            if (event === 'import')
                return moveTo('imported'); // X-09
            return refused; // SPEC-3/AC-31
        case 'spam':
            if (event === 'delete')
                return moveTo('trash', 'spam'); // X-05
            if (event === 'notSpam')
                return moveTo('active'); // X-04
            if (event === 'expire')
                return moveTo('purged'); // X-07
            return refused; // SPEC-3/AC-31
        case 'trash':
            // X-02 và X-08: về view gốc. Không có xóa vĩnh viễn (SPEC-3/AC-62).
            if (event === 'restore')
                return moveTo(current.viewBeforeTrash ?? 'active');
            if (event === 'expire')
                return moveTo('purged'); // X-06
            return refused;
        case 'imported':
            if (event === 'moveToInbox')
                return moveTo('active'); // X-10
            return refused; // SPEC-3/AC-85, AC-66, AC-54
        case 'purged':
            return ALIAS_EVENTS.has(event) ? { kind: 'notFound' } : refused;
    }
}
// DSN-1/DM-28..DM-30: khóa dòng của alias cho các thư, tính chuyển cho từng thư và ghi những thư chuyển được (view, view_before_trash, entered_view_at = now).
// Thư refused hay notFound (kể cả id không có dòng của alias này) không bị ghi gì. Chỉ đụng dòng của đúng aliasId nên alias cùng hub giữ nguyên (SPEC-3/R-17).
// Khóa theo thứ tự id để hai giao dịch chồng nhau không bế tắc. Kết quả theo thứ tự `messageIds`.
async function applyTransitions(tx, aliasId, messageIds, event, now) {
    const ids = [...new Set(messageIds)];
    const { rows } = await (0, transaction_1.selectForUpdate)(tx, `SELECT gmail_message_id, view, view_before_trash FROM alias_message_state
      WHERE alias_id = $1 AND gmail_message_id = ANY($2::text[]) ORDER BY gmail_message_id`, [aliasId, ids]);
    const byId = new Map(rows.map((row) => [row.gmail_message_id, row]));
    const results = [];
    for (const messageId of ids) {
        const row = byId.get(messageId);
        const result = row
            ? transition({ view: row.view, viewBeforeTrash: row.view_before_trash }, event)
            : { kind: 'notFound' };
        if (result.kind === 'moved') {
            await tx.query(`UPDATE alias_message_state SET view = $3, view_before_trash = $4, entered_view_at = $5
          WHERE alias_id = $1 AND gmail_message_id = $2`, [aliasId, messageId, result.to.view, result.to.viewBeforeTrash, now]);
        }
        results.push({ messageId, result });
    }
    return results;
}
