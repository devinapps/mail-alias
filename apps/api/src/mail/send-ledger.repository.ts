import type { PoolClient } from 'pg';

// DSN-1/RZ-54: sổ gửi theo bản soạn, khóa (alias_id, draft_id). Mọi hàm chạy trong giao dịch của bên gọi để khóa dòng giữ tới COMMIT.
export interface SendLedgerRow {
  state: 'sending' | 'sent';
  rfc822MessageId: string;
  gmailMessageId: string | null;
}

export const SendLedgerRepository = {
  // Tạo dòng `sending` nếu chưa có (Message-ID chọn lúc này và giữ cho mọi lần thử lại), rồi khóa dòng và trả nó.
  // Lần gọi đồng thời thứ hai chờ ở INSERT cho tới khi lần đầu COMMIT, nên sau đó thấy `sent`.
  async claim(client: PoolClient, aliasId: string, draftId: string, rfc822MessageId: string): Promise<SendLedgerRow> {
    await client.query(
      "INSERT INTO mail_send_ledger (alias_id, draft_id, rfc822_message_id, state) VALUES ($1, $2, $3, 'sending') ON CONFLICT (alias_id, draft_id) DO NOTHING",
      [aliasId, draftId, rfc822MessageId],
    );
    const { rows } = await client.query<{ state: 'sending' | 'sent'; rfc822_message_id: string; gmail_message_id: string | null }>(
      'SELECT state, rfc822_message_id, gmail_message_id FROM mail_send_ledger WHERE alias_id = $1 AND draft_id = $2 FOR UPDATE',
      [aliasId, draftId],
    );
    const row = rows[0]!;
    return { state: row.state, rfc822MessageId: row.rfc822_message_id, gmailMessageId: row.gmail_message_id };
  },

  async markSent(client: PoolClient, aliasId: string, draftId: string, gmailMessageId: string): Promise<void> {
    await client.query("UPDATE mail_send_ledger SET state = 'sent', gmail_message_id = $3, updated_at = now() WHERE alias_id = $1 AND draft_id = $2", [
      aliasId,
      draftId,
      gmailMessageId,
    ]);
  },
};
