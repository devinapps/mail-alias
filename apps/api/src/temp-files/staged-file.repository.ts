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

// SPEC-3/R-20, DSN-1/DEC-21: bản tạm chỉ còn dùng được khi last_used_at không quá 59 phút trước.
export const STAGED_FILE_TTL_MS = 59 * 60 * 1000;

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

  // SPEC-3/R-20: lần gửi (kể cả lỗi) là một lần dùng. Chỉ bản còn hạn được đặt lại last_used_at và trả về; bản quá hạn coi như không còn.
  // UPDATE khóa dòng nên không tranh chấp được với lượt dọn đang xóa cùng bản.
  static async touchUsable(db: Pick<Pool, 'query'>, aliasId: string, ids: string[], now: Date): Promise<string[]> {
    const { rows } = await db.query<{ id: string }>(
      'UPDATE staged_file SET last_used_at = $3 WHERE alias_id = $1 AND id = ANY($2::uuid[]) AND last_used_at >= $4 RETURNING id',
      [aliasId, ids, now, new Date(now.getTime() - STAGED_FILE_TTL_MS)],
    );
    return rows.map((row) => row.id);
  }

  // DSN-1/RZ-64: xóa bản không dùng quá 59 phút, trả đường dẫn đĩa của các bản đã xóa.
  async deleteExpired(now: Date): Promise<string[]> {
    const { rows } = await this.pool.query<{ disk_path: string }>('DELETE FROM staged_file WHERE last_used_at < $1 RETURNING disk_path', [new Date(now.getTime() - STAGED_FILE_TTL_MS)]);
    return rows.map((row) => row.disk_path);
  }
}
