import type { Pool } from 'pg';

// DSN-2/DM-13, RZ-10: bản ghi đã áp theo (account_id, gmail message id); khóa theo alias, không theo địa chỉ dạng chuỗi.
export class AppliedInvitationRepository {
  constructor(private readonly pool: Pool) {}

  // Thư đã `applied` hay `discarded` thì lượt sau bỏ qua (SPEC-8/R-10).
  async isSettled(accountId: string, gmailMessageId: string): Promise<boolean> {
    const result = await this.pool.query(
      "SELECT 1 FROM calendar_applied_invitation WHERE account_id = $1 AND gmail_message_id = $2 AND status IN ('applied', 'discarded')",
      [accountId, gmailMessageId],
    );
    return result.rowCount !== 0;
  }

  async markApplied(accountId: string, gmailMessageId: string): Promise<void> {
    await this.pool.query(
      "INSERT INTO calendar_applied_invitation (account_id, gmail_message_id, status) VALUES ($1, $2, 'applied') ON CONFLICT (account_id, gmail_message_id) DO UPDATE SET status = 'applied', updated_at = now()",
      [accountId, gmailMessageId],
    );
  }

  // SPEC-8/R-11: lỗi tạm (thử lại lượt sau) hay bỏ hẳn (lượt sau bỏ qua như thư đã áp).
  async markFailed(accountId: string, gmailMessageId: string, status: 'temporary' | 'discarded'): Promise<void> {
    await this.pool.query(
      'INSERT INTO calendar_applied_invitation (account_id, gmail_message_id, status) VALUES ($1, $2, $3) ON CONFLICT (account_id, gmail_message_id) DO UPDATE SET status = $3, updated_at = now()',
      [accountId, gmailMessageId, status],
    );
  }

  // SPEC-8/R-11: đặt reported_at lần đầu; true khi lượt này là lần báo đầu tiên (báo đúng một lần, DSN-2/RZ-11).
  async markReported(accountId: string, gmailMessageId: string): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE calendar_applied_invitation SET reported_at = now() WHERE account_id = $1 AND gmail_message_id = $2 AND reported_at IS NULL',
      [accountId, gmailMessageId],
    );
    return result.rowCount !== 0;
  }

  // DSN-2/DM-08: khách app giữ của sự kiện, để xét phản hồi (RZ-08). Đọc ở đây vì EventGuestRepository chỉ ghi.
  async guests(accountId: string, icalUid: string): Promise<string[]> {
    const result = await this.pool.query<{ address: string }>('SELECT address FROM event_guest WHERE account_id = $1 AND ical_uid = $2', [accountId, icalUid]);
    return result.rows.map((row) => row.address);
  }
}
