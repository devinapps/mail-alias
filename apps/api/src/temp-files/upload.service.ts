import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { PG_POOL } from '../db/db.module';
import { QuotaService } from './quota.service';
import { StagedFileRepository } from './staged-file.repository';
import { MAX_UPLOAD_BYTES, TempFileStore } from './temp-file-store';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CreateUploadInput {
  draftId: string;
  name: string;
  size: number;
  contentType: string;
}

const notFound = (): AppError => new AppError(ErrorCode.NOT_FOUND, 404);

// DSN-1/API-72..74, RZ-63: tải tệp lên tiếp tục được theo offset. Hạn mức (tổng thư 25 MB, tổng chưa gửi 50 MB) do QuotaService kiểm lúc giữ chỗ (TK-39).
@Injectable()
export class UploadService {
  // Mỗi tệp một lần ghi tại một thời điểm: PATCH song song trên cùng uploadId nhận 409 thay vì ghi chồng.
  private readonly writing = new Set<string>();

  // QuotaService dựng tại đây vì provider của TempFilesModule nằm ngoài Files của TK-39.
  private readonly quota: QuotaService;

  constructor(
    private readonly files: StagedFileRepository,
    private readonly store: TempFileStore,
    @Inject(PG_POOL) private readonly pool: Pool,
  ) {
    this.quota = new QuotaService(pool);
  }

  async create(aliasId: string, input: CreateUploadInput): Promise<{ uploadId: string; offset: number }> {
    // SPEC-3/R-19: kích thước khai báo vượt 26 214 400 byte bị từ chối trước khi nhận byte nào.
    if (input.size > MAX_UPLOAD_BYTES) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413);
    const id = randomUUID();
    await this.quota.reserve({ id, aliasId, draftId: input.draftId, originalName: input.name, size: input.size, contentType: input.contentType, diskPath: this.store.pathFor(id) });
    return { uploadId: id, offset: 0 };
  }

  // SPEC-3/R-20, DSN-1/API-75: xóa dòng (trả hạn mức) rồi xóa byte trên đĩa; của alias khác coi như không có.
  async remove(aliasId: string, uploadId: string): Promise<void> {
    const file = UUID.test(uploadId) ? await this.files.find(aliasId, uploadId) : undefined;
    if (!file) throw notFound();
    await this.files.delete(file.id);
    await this.store.remove(file.diskPath);
  }

  // DSN-1/API-71: đóng bản soạn xóa mọi tệp của bản soạn đó, chỉ của alias gọi (SPEC-3/R-20).
  async removeDraft(aliasId: string, draftId: string): Promise<void> {
    const { rows } = await this.pool.query<{ disk_path: string }>('DELETE FROM staged_file WHERE alias_id = $1 AND draft_id = $2 RETURNING disk_path', [aliasId, draftId]);
    await Promise.all(rows.map((row) => this.store.remove(row.disk_path)));
  }

  async offset(aliasId: string, uploadId: string): Promise<number> {
    const file = UUID.test(uploadId) ? await this.files.find(aliasId, uploadId) : undefined;
    if (!file) throw notFound();
    return file.bytesReceived;
  }

  async append(aliasId: string, uploadId: string, offset: number, body: AsyncIterable<Buffer>): Promise<number> {
    const file = UUID.test(uploadId) ? await this.files.find(aliasId, uploadId) : undefined;
    if (!file) throw notFound();
    if (this.writing.has(file.id)) throw new AppError(ErrorCode.CONFLICT, 409, { offset: file.bytesReceived });
    this.writing.add(file.id);
    try {
      // SPEC-3/R-19: offset sai là 409 kèm offset đúng để client tiếp tục.
      if (offset !== file.bytesReceived) throw new AppError(ErrorCode.CONFLICT, 409, { offset: file.bytesReceived });
      // SPEC-3/R-19: server đếm byte thực, không tin Content-Length; byte vượt kích thước khai báo (đã được giữ chỗ trong hạn mức) bị từ chối.
      const result = await this.store.append(file.diskPath, body, Math.min(MAX_UPLOAD_BYTES, file.size) - file.bytesReceived);
      if (result.exceeded) {
        // SPEC-3/R-19: vượt thì xóa phần đã nhận (cả các lần trước) và dòng metadata, tệp không được tính vào 50 MB.
        await this.store.remove(file.diskPath);
        await this.files.delete(file.id);
        throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413);
      }
      const received = file.bytesReceived + result.written;
      // Ngắt giữa chừng: giữ phần đã ghi để HEAD trả offset và tải tiếp (SPEC-3/R-19, AC-42).
      await this.files.setReceived(file.id, received);
      return received;
    } finally {
      this.writing.delete(file.id);
    }
  }
}
