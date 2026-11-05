import type { Pool, PoolClient } from 'pg';

export type PendingEmailKind = 'request' | 'update' | 'cancel' | 'reply';

export interface PendingEmail {
  id: string;
  eventId: string;
  kind: PendingEmailKind;
  recipients: string[];
}

// DSN-2/DM-15: thư lịch chờ gửi lại; chỉ metadata, recipients chụp lúc gửi lỗi.
export class PendingEmailRepository {
  constructor(private readonly pool: Pool) {}

  async add(accountId: string, eventId: string, kind: PendingEmailKind, recipients: string[]): Promise<void> {
    if (recipients.length === 0) return;
    await this.pool.query('INSERT INTO calendar_pending_email (account_id, event_id, kind, recipients) VALUES ($1, $2, $3, $4)', [accountId, eventId, kind, recipients]);
  }

  async list(accountId: string, eventId: string): Promise<PendingEmail[]> {
    const result = await this.pool.query<{ id: string; event_id: string; kind: PendingEmailKind; recipients: string[] }>(
      'SELECT id, event_id, kind, recipients FROM calendar_pending_email WHERE account_id = $1 AND event_id = $2 ORDER BY created_at, id',
      [accountId, eventId],
    );
    return result.rows.map((row) => ({ id: row.id, eventId: row.event_id, kind: row.kind, recipients: row.recipients }));
  }

  async exists(id: string): Promise<boolean> {
    return ((await this.pool.query('SELECT 1 FROM calendar_pending_email WHERE id = $1', [id])).rowCount ?? 0) > 0;
  }

  async remove(id: string): Promise<void> {
    await this.pool.query('DELETE FROM calendar_pending_email WHERE id = $1', [id]);
  }

  async clear(accountId: string, eventId: string): Promise<void> {
    await this.pool.query('DELETE FROM calendar_pending_email WHERE account_id = $1 AND event_id = $2', [accountId, eventId]);
  }

  // DSN-2/RZ-18: khóa tư vấn theo id dòng, giữ trên một kết nối riêng tới khi nhả.
  async tryLock(id: string): Promise<PoolClient | null> {
    const connection = await this.pool.connect();
    try {
      const result = await connection.query<{ locked: boolean }>('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked', [id]);
      if (result.rows[0]?.locked) return connection;
    } catch (error) {
      connection.release();
      throw error;
    }
    connection.release();
    return null;
  }

  async unlock(connection: PoolClient, id: string): Promise<void> {
    try {
      await connection.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [id]);
    } finally {
      connection.release();
    }
  }
}
