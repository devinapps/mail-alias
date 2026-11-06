import type { Pool, PoolClient } from 'pg';

export interface UploadSessionRow {
  id: string;
  account_id: string;
  folder_id: string;
  name: string;
  declared_size: string;
  status: 'open' | 'done' | 'failed';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// DSN-3/DM-14: bảng drive_upload_session. Phiên `open` dưới 24 giờ giữ chỗ hạn mức (SPEC-9/R-08).
export class UploadSessionRepository {
  constructor(private readonly pool: Pool) {}

  // Tổng cỡ khai báo của các phiên open dưới 24 giờ của alias; gọi trong khóa `quota:` (DSN-3/RZ-08).
  async reserved(client: PoolClient, accountId: string): Promise<number> {
    const result = await client.query<{ total: string }>(
      "SELECT COALESCE(SUM(declared_size), 0) AS total FROM drive_upload_session WHERE account_id = $1 AND status = 'open' AND created_at > now() - interval '24 hours'",
      [accountId],
    );
    return Number(result.rows[0]!.total);
  }

  async insert(client: PoolClient, input: { accountId: string; folderId: string; name: string; size: number }): Promise<string> {
    const result = await client.query<{ id: string }>(
      "INSERT INTO drive_upload_session (account_id, folder_id, name, declared_size, status) VALUES ($1, $2, $3, $4, 'open') RETURNING id",
      [input.accountId, input.folderId, input.name, input.size],
    );
    return result.rows[0]!.id;
  }

  // Phiên của đúng alias; id lạ, sai định dạng hay của alias khác đều là null.
  async findOwn(accountId: string, id: string): Promise<UploadSessionRow | null> {
    if (!UUID.test(id)) return null;
    const result = await this.pool.query<UploadSessionRow>('SELECT * FROM drive_upload_session WHERE id = $1 AND account_id = $2', [id, accountId]);
    return result.rows[0] ?? null;
  }

  async finish(id: string, status: 'done' | 'failed', fileId: string | null = null): Promise<void> {
    await this.pool.query('UPDATE drive_upload_session SET status = $2, file_id = COALESCE($3, file_id) WHERE id = $1', [id, status, fileId]);
  }

  // DSN-3/DM-14: phiên open quá 24 giờ thôi giữ chỗ và bị đánh failed.
  async expire(): Promise<number> {
    const result = await this.pool.query("UPDATE drive_upload_session SET status = 'failed' WHERE status = 'open' AND created_at <= now() - interval '24 hours'");
    return result.rowCount ?? 0;
  }
}
