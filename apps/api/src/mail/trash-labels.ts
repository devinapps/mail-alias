import type { GmailMailClient } from '../google/gmail-mail.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import type { Tx } from '../db/transaction';

export interface TrashLabelInput {
  event: 'delete' | 'restore';
  // Thư rời Spam khi alias xóa (view_before_trash = spam).
  fromSpam: boolean;
  // Mọi alias sở hữu thư đã ở Trash (hay đã hết hạn) sau thao tác này.
  allOwnersDeleted: boolean;
}

export interface TrashLabelChange {
  add: string[];
  remove: string[];
}

// SPEC-3/R-17, DSN-1/RZ-61: bảng quyết định label chung của Gmail. Xóa chỉ gắn TRASH khi mọi alias sở hữu đã xóa; xóa từ Spam gỡ SPAM trước
// (SPEC-3/AC-132, AC-133) rồi áp bảng TRASH; Restore hay Undo của một alias gỡ TRASH ngay, không gắn lại SPAM (Spam của alias lấy từ trạng thái riêng).
export function trashLabelChange({ event, fromSpam, allOwnersDeleted }: TrashLabelInput): TrashLabelChange {
  if (event === 'restore') return { add: [], remove: ['TRASH'] };
  return { add: allOwnersDeleted ? ['TRASH'] : [], remove: fromSpam ? ['SPAM'] : [] };
}

// Cùng hội thoại của cùng hub chỉ một thao tác đổi trạng thái và label tại một lúc: nếu không, hai alias xóa đồng thời đều thấy alias kia chưa xóa
// và không alias nào gắn TRASH. Khóa advisory theo giao dịch (nhả khi commit hay rollback), lấy trước khi khóa dòng trạng thái.
export async function lockThread(tx: Tx, aliasId: string, threadId: string): Promise<void> {
  await tx.query(
    `SELECT pg_advisory_xact_lock(hashtextextended(a.hub_id::text || ':' || $2, 0)) FROM account a WHERE a.id = $1`,
    [aliasId, threadId],
  );
}

export interface MovedMessage {
  messageId: string;
  fromSpam: boolean;
}

// Áp bảng quyết định cho các thư vừa đổi view của alias (trong giao dịch, sau applyTransitions nên trạng thái của alias đã mới). Lỗi Gmail ném ra
// để giao dịch rollback; không có thay đổi label thì không gọi Gmail.
export async function syncTrashLabels(
  tx: Tx,
  client: Pick<GmailMailClient, 'modifyMessage'>,
  aliasId: string,
  event: TrashLabelInput['event'],
  moved: readonly MovedMessage[],
): Promise<void> {
  if (moved.length === 0) return;
  const { rows } = await tx.query<{ id: string; hub: string; all_deleted: boolean }>(
    `SELECT s.gmail_message_id AS id, h.address AS hub, bool_and(s.view IN ('trash', 'purged')) AS all_deleted
       FROM account me
       JOIN hub h ON h.id = me.hub_id
       JOIN account owner ON owner.hub_id = me.hub_id
       JOIN alias_message_state s ON s.alias_id = owner.id
      WHERE me.id = $1 AND s.gmail_message_id = ANY($2::text[])
      GROUP BY s.gmail_message_id, h.address`,
    [aliasId, moved.map((item) => item.messageId)],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const { messageId, fromSpam } of moved) {
    const row = byId.get(messageId);
    if (!row) continue;
    const change = trashLabelChange({ event, fromSpam, allOwnersDeleted: row.all_deleted });
    if (change.add.length === 0 && change.remove.length === 0) continue;
    await client.modifyMessage({ flow: GOOGLE_FLOW.hub, mailbox: row.hub }, messageId, { addLabelIds: change.add, removeLabelIds: change.remove });
  }
}
