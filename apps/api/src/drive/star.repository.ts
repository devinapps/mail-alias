import type { Pool } from 'pg';

// DSN-3/DM-08: sao của alias nằm ở bảng drive_star (migration 0042), không trên Drive.
export class StarRepository {
  constructor(private readonly pool: Pool) {}

  // SPEC-9/R-19: gắn sao lần hai không đổi created_at.
  async star(accountId: string, fileId: string): Promise<void> {
    await this.pool.query('INSERT INTO drive_star (account_id, file_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [accountId, fileId]);
  }

  async unstar(accountId: string, fileId: string): Promise<void> {
    await this.pool.query('DELETE FROM drive_star WHERE account_id = $1 AND file_id = $2', [accountId, fileId]);
  }
}
