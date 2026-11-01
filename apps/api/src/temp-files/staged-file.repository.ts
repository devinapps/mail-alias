import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

export interface StagedFile {
  id: string;
  aliasId: string;
  size: number;
  bytesReceived: number;
  diskPath: string;
}

export interface NewStagedFile {
  id: string;
  aliasId: string;
  draftId: string;
  originalName: string;
  size: number;
  contentType: string;
  diskPath: string;
}

interface Row {
  id: string;
  alias_id: string;
  size: string;
  bytes_received: string;
  disk_path: string;
}

// DSN-1/DM-31: metadata tệp tạm. Mọi tra cứu theo id kèm alias_id (SPEC-3/R-04): của alias khác coi như không có.
@Injectable()
export class StagedFileRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async insert(file: NewStagedFile): Promise<void> {
    await this.pool.query(
      `INSERT INTO staged_file (id, alias_id, draft_id, original_name, size, content_type, disk_path) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [file.id, file.aliasId, file.draftId, file.originalName, file.size, file.contentType, file.diskPath],
    );
  }

  async find(aliasId: string, id: string): Promise<StagedFile | undefined> {
    const { rows } = await this.pool.query<Row>('SELECT id, alias_id, size, bytes_received, disk_path FROM staged_file WHERE id = $1 AND alias_id = $2', [id, aliasId]);
    const row = rows[0];
    return row && { id: row.id, aliasId: row.alias_id, size: Number(row.size), bytesReceived: Number(row.bytes_received), diskPath: row.disk_path };
  }

  // Mỗi lần ghi là một lần dùng (SPEC-3/R-20): last_used_at đặt lại.
  async setReceived(id: string, bytesReceived: number): Promise<void> {
    await this.pool.query('UPDATE staged_file SET bytes_received = $2, last_used_at = now() WHERE id = $1', [id, bytesReceived]);
  }

  async delete(id: string): Promise<void> {
    await this.pool.query('DELETE FROM staged_file WHERE id = $1', [id]);
  }
}
