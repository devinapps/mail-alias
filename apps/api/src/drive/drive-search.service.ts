import type { DriveFile } from '../google/drive.client';
import { type DriveItem, type DriveReadService } from './drive-read.service';
import { escapeQueryValue, isOwnedBy, ownerQuery } from './owner-tag';

export interface DriveSearchHit extends DriveItem {
  location: { id: string; name: string }[];
}

export interface DriveSearchResult {
  items: DriveSearchHit[];
  nextPageToken: string | null;
}

const PAGE_SIZE = 100;
const LIST_FIELDS = 'nextPageToken,files(id,name,mimeType,parents,appProperties,trashed,explicitlyTrashed,size,modifiedTime,shared)';

// DSN-3/API-02, RZ-22: tìm theo tên và nội dung trên Drive của alias. Dùng lại phần đọc của DriveReadService (TK-05):
// own(), fetchOwn, breadcrumb, starredIds, item (trường cố định) và client, để client, múi giờ và thẻ chỉ có một nguồn.
export class DriveSearchService {
  constructor(private readonly reads: DriveReadService) {}

  async search(accountId: string, q: string, pageToken?: string): Promise<DriveSearchResult> {
    const reads = this.reads;
    const drive = await reads.own(accountId);
    // SPEC-9/R-22: chuỗi tìm đi qua escapeQueryValue nên dấu nháy hay cú pháp truy vấn được tìm như văn bản thuần.
    const value = escapeQueryValue(q);
    // SPEC-9/R-22, R-03: chỉ mục mang thẻ của alias, không ở Trash.
    const query = `(name contains '${value}' or fullText contains '${value}') and ${ownerQuery(accountId)} and trashed = false`;
    const page = await reads['drive']().listFiles(drive.ref, { q: query, pageSize: PAGE_SIZE, fields: LIST_FIELDS, ...(pageToken === undefined ? {} : { pageToken }) });
    const files = page.files.filter((file) => isOwnedBy(file, accountId) && file.id !== drive.rootId && file.trashed !== true);
    const starred = await reads['starredIds'](accountId, files.map((file) => file.id));
    const items: DriveSearchHit[] = [];
    for (const file of files) items.push({ ...reads['item'](file, starred.has(file.id)), location: await this.location(accountId, drive, file) });
    return { items, nextPageToken: page.nextPageToken ?? null };
  }

  // SPEC-9/R-22, DSN-3/RZ-22: vị trí là đường dẫn các cha tới gốc của alias (tên My Drive), dựng từ cha trực tiếp.
  private async location(accountId: string, drive: Awaited<ReturnType<DriveReadService['own']>>, file: DriveFile): Promise<{ id: string; name: string }[]> {
    const parentId = file.parents?.[0];
    if (parentId === undefined) return [];
    const parent = await this.reads['fetchOwn'](drive.ref, accountId, parentId);
    return parent === null ? [] : this.reads['breadcrumb'](accountId, drive, parent);
  }
}
