import { Injectable } from '@nestjs/common';
import type { Tx } from '../db/transaction';
import type { AliasRef, IndexedMessage } from './state-writer';

// DSN-1/CMP-07, DSN-1/DM-35: truy vấn của chỉ mục metadata. Mọi hàm chạy trong giao dịch của người gọi.
@Injectable()
export class MailIndexRepository {
  // Alias của hub; địa chỉ trả về nguyên văn từ DB, người gọi chuẩn hóa trước khi so.
  async aliasesOfHub(tx: Tx, hubId: string): Promise<AliasRef[]> {
    const { rows } = await tx.query<AliasRef>("SELECT id, address FROM account WHERE hub_id = $1 AND role = 'alias'", [hubId]);
    return rows;
  }

  // SPEC-3/R-01: alias của hub có bản ghi sở hữu, theo id thư.
  async ownersOf(tx: Tx, hubId: string, messageIds: readonly string[]): Promise<Map<string, Set<string>>> {
    const { rows } = await tx.query<{ gmail_message_id: string; alias_id: string }>(
      `SELECT DISTINCT o.gmail_message_id, o.alias_id
         FROM message_ownership o JOIN account a ON a.id = o.alias_id
        WHERE a.hub_id = $1 AND o.gmail_message_id = ANY($2::text[])`,
      [hubId, messageIds],
    );
    const owners = new Map<string, Set<string>>();
    for (const row of rows) {
      const set = owners.get(row.gmail_message_id) ?? new Set<string>();
      set.add(row.alias_id);
      owners.set(row.gmail_message_id, set);
    }
    return owners;
  }

  // Lập chỉ mục lại cùng một thư chỉ làm mới label và địa chỉ (DSN-1/RSK-02).
  async upsertMessage(tx: Tx, hubId: string, message: IndexedMessage): Promise<void> {
    await tx.query(
      `INSERT INTO message_index (hub_id, id, thread_id, internal_date, to_addresses, cc_addresses, delivered_to, from_address, labels)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (hub_id, id) DO UPDATE SET
         thread_id = EXCLUDED.thread_id, internal_date = EXCLUDED.internal_date, to_addresses = EXCLUDED.to_addresses,
         cc_addresses = EXCLUDED.cc_addresses, delivered_to = EXCLUDED.delivered_to, from_address = EXCLUDED.from_address,
         labels = EXCLUDED.labels`,
      [
        hubId,
        message.id,
        message.threadId,
        message.internalDate,
        message.to,
        message.cc,
        message.deliveredTo,
        message.from,
        message.labels,
      ],
    );
  }
}
