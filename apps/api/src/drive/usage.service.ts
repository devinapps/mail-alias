import type { DriveReadService, OwnDrive } from './drive-read.service';
import { ownerQuery } from './owner-tag';

export type DriveUsage = { usedBytes: number; capBytes: number } | { unavailable: true };

const PAGE_SIZE = 1000;

// DSN-3/CMP-01, DEC-03: dung lượng đang dùng hỏi Drive mỗi lần.
export class DriveUsageService {
  constructor(
    private readonly reads: DriveReadService,
    private readonly cap: () => number,
  ) {}

  // SPEC-9/R-08, DSN-3/RZ-08: tổng quotaBytesUsed của mọi mục mang thẻ, kể cả trong Trash; mục không báo cỡ tính 0.
  async used(accountId: string, own: OwnDrive): Promise<number> {
    let total = 0;
    let pageToken: string | undefined;
    do {
      const page = await this.reads.drive().listFiles(own.ref, {
        q: ownerQuery(accountId),
        pageSize: PAGE_SIZE,
        fields: 'nextPageToken,files(id,quotaBytesUsed)',
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      for (const file of page.files) total += Number(file.quotaBytesUsed ?? 0) || 0;
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return total;
  }

  // DSN-3/API-03, RZ-09: lỗi đọc thì `unavailable`, không coi là 0.
  async usage(accountId: string): Promise<DriveUsage> {
    try {
      const own = await this.reads.own(accountId);
      return { usedBytes: await this.used(accountId, own), capBytes: this.cap() };
    } catch {
      return { unavailable: true };
    }
  }
}
