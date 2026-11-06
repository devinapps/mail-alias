import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { advisoryXactLock, type Tx, withTransaction } from '../../db/transaction';

export interface AliasDriveOwner {
  address: string;
  hubAddress: string;
}

// DSN-3/DM-01: bảng alias_drive_root (một dòng mỗi alias), cùng chủ thư mục (địa chỉ alias và hub) để mạo danh hub.
@Injectable()
export class AliasDriveRootRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async folderId(accountId: string, tx?: Tx): Promise<string | null> {
    const sql = 'SELECT folder_id FROM alias_drive_root WHERE account_id = $1';
    const result = tx === undefined ? await this.pool.query<{ folder_id: string }>(sql, [accountId]) : await tx.query<{ folder_id: string }>(sql, [accountId]);
    return result.rows[0]?.folder_id ?? null;
  }

  async owner(accountId: string): Promise<AliasDriveOwner | null> {
    const result = await this.pool.query<{ address: string; hub_address: string }>(
      'SELECT a.address, h.address AS hub_address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1',
      [accountId],
    );
    const row = result.rows[0];
    return row === undefined ? null : { address: row.address, hubAddress: row.hub_address };
  }

  async accountIdByAddress(address: string): Promise<string | null> {
    const result = await this.pool.query<{ id: string }>('SELECT id FROM account WHERE address = $1', [address]);
    return result.rows[0]?.id ?? null;
  }

  // DSN-3/RZ-01: khóa `drv:<account_id>` dùng chung cho tạo bù lúc mở và bước cấp phát `drive_folder`.
  withRootLock<T>(accountId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withTransaction(this.pool, async (tx) => {
      await advisoryXactLock(tx, `drv:${accountId}`);
      return fn(tx);
    });
  }

  async upsert(tx: Tx, accountId: string, folderId: string): Promise<void> {
    await tx.query(
      'INSERT INTO alias_drive_root (account_id, folder_id) VALUES ($1, $2) ON CONFLICT (account_id) DO UPDATE SET folder_id = EXCLUDED.folder_id, created_at = now()',
      [accountId, folderId],
    );
  }
}
