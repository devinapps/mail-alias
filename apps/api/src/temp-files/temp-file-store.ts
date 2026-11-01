import { open, rm } from 'node:fs/promises';
import { join } from 'node:path';

// SPEC-3/R-19: giới hạn một thư 25 MB, 1 MB là 1 048 576 byte.
export const MAX_UPLOAD_BYTES = 25 * 1_048_576;

export interface AppendResult {
  // Byte đã ghi xuống đĩa trong lần gọi này.
  written: number;
  // Có byte vượt giới hạn: byte đầu tiên vượt (thứ 26 214 401) không được ghi, nguồn bị dừng đọc.
  exceeded: boolean;
  // Nguồn lỗi hay bị ngắt giữa chừng; phần đã ghi vẫn còn trên đĩa.
  interrupted: boolean;
}

// DSN-1/RZ-63, IC-04: byte tệp tạm nằm trên đĩa EC2; metadata ở staged_file (StagedFileRepository).
export class TempFileStore {
  constructor(private readonly tempDir: string) {}

  pathFor(id: string): string {
    return join(this.tempDir, id);
  }

  // Ghi nối tiếp từng đoạn và đếm byte thực. `room` là số byte còn được nhận; đoạn làm vượt thì không ghi và dừng đọc.
  async append(path: string, source: AsyncIterable<Buffer>, room: number): Promise<AppendResult> {
    const file = await open(path, 'a');
    let written = 0;
    try {
      for await (const chunk of source) {
        if (written + chunk.length > room) return { written, exceeded: true, interrupted: false };
        await file.write(chunk);
        written += chunk.length;
      }
      return { written, exceeded: false, interrupted: false };
    } catch {
      return { written, exceeded: false, interrupted: true };
    } finally {
      await file.close();
    }
  }

  remove(path: string): Promise<void> {
    return rm(path, { force: true });
  }
}
