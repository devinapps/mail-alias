import { AppError } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import type { DriveFile } from '../google/drive.client';
import { FOLDER_MIME, type DriveItem, type DriveReadService, type OwnDrive } from './drive-read.service';
import { sanitizeName } from './name';
import { ownerTag } from './owner-tag';
import type { StarRepository } from './star.repository';

export interface DriveItemUpdate {
  name?: string;
  parentId?: string;
  starred?: boolean;
}

// fixtures/drive-item-update.not-applied.response.json
const NOT_APPLIED_MESSAGE = 'Drive đã nhận nhưng chưa áp dụng thay đổi.';

const tooLong = (): AppError => new AppError('NAME_TOO_LONG', 422);
// SPEC-9/R-06, DSN-3/RZ-06: Drive nhận mà không áp dụng thì báo riêng, không báo thành công.
const notApplied = (): AppError => new AppError('NOT_APPLIED', 502, { message: NOT_APPLIED_MESSAGE });

// DSN-3/CMP-01: ghi Drive của alias (API-04, API-05). Mọi thao tác theo id đi qua loadOwnItem (SPEC-9/R-03): id lạ, của alias khác hay trong Trash cùng một 404.
export class DriveWriteService {
  constructor(
    private readonly reads: DriveReadService,
    private readonly stars: StarRepository,
  ) {}

  // DSN-3/API-04, RZ-19.
  async createFolder(accountId: string, parentId: string, rawName: string): Promise<{ item: DriveItem }> {
    // SPEC-9/R-05: tên rỗng khi tạo thư mục bị từ chối; quá 500 byte bị từ chối.
    const name = sanitizeName(rawName);
    if (name.kind === 'empty') throw new AppError('NAME_EMPTY', 422);
    if (name.kind === 'too_long') throw tooLong();
    const { file: parent, own } = await this.reads.loadOwnItem(accountId, parentId);
    if (parent.mimeType !== FOLDER_MIME) throw aliasObjectNotFound();
    // SPEC-9/R-02: thư mục mới mang thẻ chủ sở hữu do backend đặt.
    const created = await this.reads.drive().createFile(own.ref, { name: name.name, mimeType: FOLDER_MIME, parents: [parentId], appProperties: ownerTag(accountId) });
    // SPEC-9/R-06: đọc lại sau ghi.
    const saved = await this.reads.fetchOwn(own.ref, accountId, created.id);
    if (saved === null || saved.name !== name.name || !(saved.parents ?? []).includes(parentId)) throw notApplied();
    return { item: this.reads.item(saved, false) };
  }

  // DSN-3/API-05: đổi tên, di chuyển, gắn sao (SPEC-9/X-04).
  async update(accountId: string, id: string, change: DriveItemUpdate): Promise<{ item: DriveItem }> {
    const { file, own } = await this.reads.loadOwnItem(accountId, id);

    // SPEC-9/R-05: đổi tên rỗng hay không đổi thì không làm gì; quá 500 byte bị từ chối.
    let name: string | undefined;
    if (change.name !== undefined) {
      const clean = sanitizeName(change.name);
      if (clean.kind === 'too_long') throw tooLong();
      if (clean.kind === 'ok' && clean.name !== file.name) name = clean.name;
    }

    // SPEC-9/R-19: đích mang thẻ, là thư mục, không phải chính mục hay hậu duệ của nó.
    let target: string | undefined;
    if (change.parentId !== undefined && !(file.parents ?? []).includes(change.parentId)) {
      await this.checkDestination(accountId, own, file, change.parentId);
      target = change.parentId;
    }

    let current = file;
    if (name !== undefined || target !== undefined) {
      await this.reads.drive().updateFile(
        own.ref,
        id,
        name === undefined ? {} : { name },
        target === undefined ? {} : { addParents: target, removeParents: (file.parents ?? []).join(',') },
      );
      // SPEC-9/R-06: đọc lại; khác yêu cầu → 502 NOT_APPLIED.
      const saved = await this.reads.fetchOwn(own.ref, accountId, id);
      if (saved === null || (name !== undefined && saved.name !== name) || (target !== undefined && !(saved.parents ?? []).includes(target))) throw notApplied();
      current = saved;
    }

    // SPEC-9/R-19, DSN-3/DM-08: sao nằm trong drive_star.
    if (change.starred === true) await this.stars.star(accountId, id);
    if (change.starred === false) await this.stars.unstar(accountId, id);
    const starred = await this.reads.starredIds(accountId, [id]);
    return { item: this.reads.item(current, starred.has(id)) };
  }

  private async checkDestination(accountId: string, own: OwnDrive, file: DriveFile, destinationId: string): Promise<void> {
    if (destinationId === file.id) throw new AppError('MOVE_INTO_SELF', 422);
    const { file: destination } = await this.reads.loadOwnItem(accountId, destinationId, own);
    if (destination.mimeType !== FOLDER_MIME) throw new AppError('NOT_A_FOLDER', 422);
    // DSN-3/RZ-19: đi lên cha của đích; gặp chính mục là đích nằm trong nó.
    const seen = new Set<string>();
    let cursor: DriveFile | null = destination;
    while (cursor !== null && cursor.id !== own.rootId && !seen.has(cursor.id)) {
      if (cursor.id === file.id) throw new AppError('MOVE_INTO_SELF', 422);
      seen.add(cursor.id);
      const parent: string | undefined = cursor.parents?.[0];
      cursor = parent === undefined ? null : await this.reads.fetchOwn(own.ref, accountId, parent);
    }
  }
}
