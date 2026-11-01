import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppError, ErrorCode } from '../common/errors/error-codes';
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

// DSN-1/API-72..74, RZ-63: tải tệp lên tiếp tục được theo offset. Hạn mức theo alias (tổng 50 MB) thuộc TK-39.
@Injectable()
export class UploadService {
  // Mỗi tệp một lần ghi tại một thời điểm: PATCH song song trên cùng uploadId nhận 409 thay vì ghi chồng.
  private readonly writing = new Set<string>();

  constructor(
    private readonly files: StagedFileRepository,
    private readonly store: TempFileStore,
  ) {}

  async create(aliasId: string, input: CreateUploadInput): Promise<{ uploadId: string; offset: number }> {
    // SPEC-3/R-19: kích thước khai báo vượt 26 214 400 byte bị từ chối trước khi nhận byte nào.
    if (input.size > MAX_UPLOAD_BYTES) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413);
    const id = randomUUID();
    await this.files.insert({ id, aliasId, draftId: input.draftId, originalName: input.name, size: input.size, contentType: input.contentType, diskPath: this.store.pathFor(id) });
    return { uploadId: id, offset: 0 };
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
      // SPEC-3/R-19: server đếm byte thực, không tin Content-Length hay kích thước khai báo.
      const result = await this.store.append(file.diskPath, body, MAX_UPLOAD_BYTES - file.bytesReceived);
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
