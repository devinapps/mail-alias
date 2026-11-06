import { AppError, ErrorCode } from '../common/errors/error-codes';
import { DriveApiError, type DriveFile } from '../google/drive.client';
import { FOLDER_MIME, type DriveReadService, type OwnDrive } from './drive-read.service';
import { escapeQueryValue, isOwnedBy } from './owner-tag';

// DSN-3/API-06: fixtures/drive-trash.response.json.
export interface TrashOutcome {
  done: string[];
  failed: { id: string; code: string }[];
  restoredToRoot: string[];
}

// DSN-3/API-07: fixtures/drive-delete.response.json; `failed` chỉ có khi có mục mang thẻ chưa ở Trash (DSN-3/RZ-12).
export interface DeleteOutcome {
  done: string[];
  failed?: { id: string; code: string }[];
}

const TRASHED_FROM = 'trashedFrom';
const CHILD_FIELDS = `nextPageToken,files(id,mimeType,appProperties)`;

const failure = (error: unknown): string => {
  if (error instanceof AppError) return error.code;
  throw error;
};

// DSN-3/CMP-01, RZ-11, RZ-12: Trash, khôi phục, xóa vĩnh viễn theo từng id; một id lỗi không chặn id khác.
export class DriveTrashService {
  constructor(private readonly reads: DriveReadService) {}

  // DSN-3/API-06. SPEC-9/R-11, X-01.
  async trash(accountId: string, ids: string[]): Promise<TrashOutcome> {
    const own = await this.reads.own(accountId);
    const outcome: TrashOutcome = { done: [], failed: [], restoredToRoot: [] };
    for (const id of new Set(ids)) {
      try {
        // SPEC-9/R-03: id lạ, của alias khác hay đã ở Trash → NOT_FOUND.
        const { file } = await this.reads.loadOwnItem(accountId, id, own);
        if (file.id === own.rootId) throw new AppError(ErrorCode.NOT_FOUND, 404);
        // DSN-3/RZ-11: hậu duệ không mang thẻ thì từ chối thư mục, không đụng mục của alias khác.
        await this.checkDescendants(accountId, own, file);
        // DSN-3/RZ-11: ghi trashedFrom = cha hiện tại rồi trashed=true, đọc lại (SPEC-9/R-06).
        const from = file.parents?.[0] ?? own.rootId;
        await this.reads.drive().updateFile(own.ref, id, { trashed: true, appProperties: { [TRASHED_FROM]: from } });
        const saved = await this.reads.fetchOwn(own.ref, accountId, id);
        if (saved?.trashed !== true) throw new AppError('NOT_APPLIED', 502);
        outcome.done.push(id);
      } catch (error) {
        outcome.failed.push({ id, code: failure(error) });
      }
    }
    return outcome;
  }

  // DSN-3/API-06. SPEC-9/R-11, X-02: về cha cũ; cha không còn, không mang thẻ hay đang ở Trash thì về My Drive và báo trong restoredToRoot.
  async restore(accountId: string, ids: string[]): Promise<TrashOutcome> {
    const own = await this.reads.own(accountId);
    const outcome: TrashOutcome = { done: [], failed: [], restoredToRoot: [] };
    for (const id of new Set(ids)) {
      try {
        const file = await this.reads.fetchOwn(own.ref, accountId, id);
        if (file === null) throw new AppError(ErrorCode.NOT_FOUND, 404);
        if (file.trashed !== true) {
          outcome.done.push(id);
          continue;
        }
        const from = file.appProperties?.[TRASHED_FROM];
        const parent = from === undefined ? null : await this.reads.fetchOwn(own.ref, accountId, from);
        const target = parent !== null && parent.trashed !== true && parent.mimeType === FOLDER_MIME ? parent.id : own.rootId;
        const current = file.parents ?? [];
        const move = current.includes(target) ? {} : { addParents: target, removeParents: current.join(',') };
        await this.reads.drive().updateFile(own.ref, id, { trashed: false, appProperties: { [TRASHED_FROM]: null } }, move);
        // SPEC-9/R-06: đọc lại.
        const saved = await this.reads.fetchOwn(own.ref, accountId, id);
        if (saved === null || saved.trashed === true || !(saved.parents ?? []).includes(target)) throw new AppError('NOT_APPLIED', 502);
        outcome.done.push(id);
        if (target !== from) outcome.restoredToRoot.push(id);
      } catch (error) {
        outcome.failed.push({ id, code: failure(error) });
      }
    }
    return outcome;
  }

  // DSN-3/API-07. SPEC-9/R-12, X-03: id lạ, không mang thẻ hay Google trả 404 đều vào done và không làm gì.
  async deleteForever(accountId: string, ids: string[]): Promise<DeleteOutcome> {
    const own = await this.reads.own(accountId);
    const done: string[] = [];
    const failed: { id: string; code: string }[] = [];
    for (const id of new Set(ids)) {
      const file = await this.reads.fetchOwn(own.ref, accountId, id);
      if (file === null) {
        done.push(id);
        continue;
      }
      try {
        // DSN-3/RZ-12: chỉ xóa mục mang thẻ và đang ở Trash.
        if (file.trashed !== true || file.id === own.rootId) throw new AppError('NOT_IN_TRASH', 409);
        await this.checkDescendants(accountId, own, file);
        await this.reads.drive().deleteFile(own.ref, id);
        done.push(id);
      } catch (error) {
        if (error instanceof DriveApiError && error.status === 404) done.push(id);
        else failed.push({ id, code: failure(error) });
      }
    }
    return failed.length === 0 ? { done } : { done, failed };
  }

  // DSN-3/RZ-11: duyệt hậu duệ (kể cả trong Trash); có mục không mang thẻ của alias thì FOREIGN_DESCENDANT.
  private async checkDescendants(accountId: string, own: OwnDrive, file: DriveFile): Promise<void> {
    if (file.mimeType !== FOLDER_MIME) return;
    const queue = [file.id];
    const seen = new Set(queue);
    while (queue.length > 0) {
      const folderId = queue.shift()!;
      let pageToken: string | undefined;
      do {
        const page = await this.reads
          .drive()
          .listFiles(own.ref, { q: `'${escapeQueryValue(folderId)}' in parents`, pageSize: 1000, fields: CHILD_FIELDS, ...(pageToken === undefined ? {} : { pageToken }) });
        for (const child of page.files) {
          if (!isOwnedBy(child, accountId)) throw new AppError('FOREIGN_DESCENDANT', 409);
          if (child.mimeType === FOLDER_MIME && !seen.has(child.id)) {
            seen.add(child.id);
            queue.push(child.id);
          }
        }
        pageToken = page.nextPageToken ?? undefined;
      } while (pageToken !== undefined);
    }
  }
}
