"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.trashLabelChange = trashLabelChange;
exports.lockThread = lockThread;
exports.syncTrashLabels = syncTrashLabels;
const google_flow_1 = require("../google/google-flow");
// SPEC-3/R-17, DSN-1/RZ-61: bảng quyết định label chung của Gmail. Xóa chỉ gắn TRASH khi mọi alias sở hữu đã xóa; xóa từ Spam gỡ SPAM trước
// (SPEC-3/AC-132, AC-133) rồi áp bảng TRASH; Restore hay Undo của một alias gỡ TRASH ngay, không gắn lại SPAM (Spam của alias lấy từ trạng thái riêng).
function trashLabelChange({ event, fromSpam, allOwnersDeleted }) {
    if (event === 'restore')
        return { add: [], remove: ['TRASH'] };
    return { add: allOwnersDeleted ? ['TRASH'] : [], remove: fromSpam ? ['SPAM'] : [] };
}
// Cùng hội thoại của cùng hub chỉ một thao tác đổi trạng thái và label tại một lúc: nếu không, hai alias xóa đồng thời đều thấy alias kia chưa xóa
// và không alias nào gắn TRASH. Khóa advisory theo giao dịch (nhả khi commit hay rollback), lấy trước khi khóa dòng trạng thái.
async function lockThread(tx, aliasId, threadId) {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended(a.hub_id::text || ':' || $2, 0)) FROM account a WHERE a.id = $1`, [aliasId, threadId]);
}
// Áp bảng quyết định cho các thư vừa đổi view của alias (trong giao dịch, sau applyTransitions nên trạng thái của alias đã mới). Lỗi Gmail ném ra
// để giao dịch rollback; không có thay đổi label thì không gọi Gmail.
async function syncTrashLabels(tx, client, aliasId, event, moved) {
    if (moved.length === 0)
        return;
    const { rows } = await tx.query(`SELECT s.gmail_message_id AS id, h.address AS hub, bool_and(s.view IN ('trash', 'purged')) AS all_deleted
       FROM account me
       JOIN hub h ON h.id = me.hub_id
       JOIN account owner ON owner.hub_id = me.hub_id
       JOIN alias_message_state s ON s.alias_id = owner.id
      WHERE me.id = $1 AND s.gmail_message_id = ANY($2::text[])
      GROUP BY s.gmail_message_id, h.address`, [aliasId, moved.map((item) => item.messageId)]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const { messageId, fromSpam } of moved) {
        const row = byId.get(messageId);
        if (!row)
            continue;
        const change = trashLabelChange({ event, fromSpam, allOwnersDeleted: row.all_deleted });
        if (change.add.length === 0 && change.remove.length === 0)
            continue;
        await client.modifyMessage({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: row.hub }, messageId, { addLabelIds: change.add, removeLabelIds: change.remove });
    }
}
