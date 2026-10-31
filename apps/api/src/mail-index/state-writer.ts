import { Injectable } from '@nestjs/common';
import type { Tx } from '../db/transaction';
import { normalizeAddress, sameAddress } from './address';

// DSN-1/CMP-07: thư đã tách header, dạng chỉ mục lưu (địa chỉ đã chuẩn hóa bằng parser của address.ts).
export interface IndexedMessage {
  id: string;
  threadId: string;
  // internalDate của Gmail, mili giây.
  internalDate: number;
  labels: string[];
  to: string[];
  cc: string[];
  deliveredTo: string[];
  // Chỉ có khi thư mang label SENT (DSN-1/RZ-45); thư đến không bao giờ mang From vào chỉ mục.
  from: string | null;
}

export interface AliasRef {
  id: string;
  address: string;
}

export interface InitialState {
  aliasId: string;
  read: boolean;
  sentByAlias: boolean;
  view: 'active' | 'spam';
  enteredViewAt: Date;
}

// SPEC-3/R-01, DSN-1/RZ-45: alias nào có thư này và trạng thái đầu của nó (SPEC-3/R-06, DSN-1/RZ-50).
// `owned` là các alias có dòng message_ownership cho thư. `spamAtArrival` là có SPAM lúc thư tới (nhãn trong record messagesAdded),
// không nêu thì dùng nhãn hiện tại của thư. Hàm thuần, không đọc DB hay Gmail.
export function initialStates(
  message: IndexedMessage,
  aliases: readonly AliasRef[],
  owned: ReadonlySet<string>,
  spamAtArrival: boolean = message.labels.includes('SPAM'),
): InitialState[] {
  const states: InitialState[] = [];
  const hasSent = message.labels.includes('SENT');
  const hasSpam = spamAtArrival;
  for (const alias of aliases) {
    const target = normalizeAddress(alias.address);
    if (target === '') continue;
    // SPEC-3/R-01: hub đã gửi (label SENT) với alias là From; From của thư đến không bao giờ được xét.
    const sentByAlias = hasSent && message.from !== null && sameAddress(message.from, target);
    // SPEC-3/R-01, SPEC-3/R-02: To, Cc, Delivered-To so từng địa chỉ đã tách, hoặc có bản ghi sở hữu.
    const received =
      owned.has(alias.id) ||
      [message.to, message.cc, message.deliveredTo].some((list) => list.some((address) => sameAddress(address, target)));
    if (!sentByAlias && !received) continue;
    states.push({
      aliasId: alias.id,
      // SPEC-3/R-06: chưa đọc với alias nhận, đã đọc với alias tự gửi; spam chỉ khi Google gắn SPAM lúc thư tới.
      read: sentByAlias,
      sentByAlias,
      view: !sentByAlias && hasSpam ? 'spam' : 'active',
      // DSN-1/DM-30: thời điểm vào view là thời điểm hub nhận thư.
      enteredViewAt: new Date(message.internalDate),
    });
  }
  return states;
}

// DSN-1/RZ-50: ghi trạng thái đầu. Dòng đã có thì giữ nguyên (không đổi đọc hay view của thư đã có trạng thái).
@Injectable()
export class StateWriter {
  // DSN-1/RZ-50: id thư (trong số `messageIds`) đã có trạng thái của ít nhất một alias của hub, mọi view kể cả purged.
  // Chỉ đọc: SPAM đến muộn không bao giờ đổi một dòng trạng thái nào.
  async messagesWithState(tx: Tx, hubId: string, messageIds: readonly string[]): Promise<Set<string>> {
    if (messageIds.length === 0) return new Set();
    const { rows } = await tx.query<{ gmail_message_id: string }>(
      `SELECT DISTINCT s.gmail_message_id
         FROM alias_message_state s JOIN account a ON a.id = s.alias_id
        WHERE a.hub_id = $1 AND s.gmail_message_id = ANY($2::text[])`,
      [hubId, messageIds],
    );
    return new Set(rows.map((row) => row.gmail_message_id));
  }

  async writeInitial(tx: Tx, messageId: string, states: readonly InitialState[]): Promise<void> {
    if (states.length === 0) return;
    await tx.query(
      `INSERT INTO alias_message_state (alias_id, gmail_message_id, read, sent_by_alias, view, entered_view_at)
       SELECT s.alias_id, $1, s.read, s.sent_by_alias, s.view::message_view, s.entered_view_at
         FROM unnest($2::uuid[], $3::boolean[], $4::boolean[], $5::text[], $6::timestamptz[])
              AS s(alias_id, read, sent_by_alias, view, entered_view_at)
       ON CONFLICT (alias_id, gmail_message_id) DO NOTHING`,
      [
        messageId,
        states.map((state) => state.aliasId),
        states.map((state) => state.read),
        states.map((state) => state.sentByAlias),
        states.map((state) => state.view),
        states.map((state) => state.enteredViewAt),
      ],
    );
  }
}
