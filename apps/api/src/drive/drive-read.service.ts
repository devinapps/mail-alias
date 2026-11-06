import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { CONFIG } from '../common/config/config.module';
import { AppError, ErrorCode } from '../common/errors/error-codes';
import { aliasObjectNotFound } from '../common/guards/alias-isolation.guard';
import { PG_POOL } from '../db/db.module';
import { DriveApiError, DriveClient, type DriveFile, type DriveRef } from '../google/drive.client';
import { GOOGLE_FLOW } from '../google/google-flow';
import { AliasDriveRootRepository } from './alias-root/alias-root.repository';
import { AliasDriveRootService } from './alias-root/alias-root.service';
import { escapeQueryValue, isOwnedBy, ownerQuery } from './owner-tag';

export const DRIVE_VIEWS = ['folder', 'recent', 'starred', 'trash'] as const;
export type DriveView = (typeof DRIVE_VIEWS)[number];
export const DRIVE_SORTS = ['name', 'modifiedTime', 'size'] as const;
export type DriveSort = (typeof DRIVE_SORTS)[number];
export type DriveOrder = 'asc' | 'desc';

export interface DriveListQuery {
  view: DriveView;
  folder?: string;
  sort?: DriveSort;
  order?: DriveOrder;
  pageToken?: string;
}

// DSN-3/API-01, RZ-04: danh sách trường cố định; không owners, lastModifyingUser, sharingUser hay appProperties.
export interface DriveItem {
  id: string;
  name: string;
  kind: 'folder' | 'file';
  size: number | null;
  modifiedAt: string;
  starred: boolean;
  shared: boolean;
}

export interface DriveList {
  items: DriveItem[];
  breadcrumb: { id: string; name: string }[];
  nextPageToken: string | null;
}

export interface OwnDrive {
  ref: DriveRef;
  rootId: string;
}

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
const PAGE_SIZE = 100;
const ROOT_NAME = 'My Drive';
const ITEM_FIELDS = 'id,name,mimeType,parents,appProperties,trashed,explicitlyTrashed,size,modifiedTime,shared';
const LIST_FIELDS = `nextPageToken,files(${ITEM_FIELDS})`;
// Con trỏ trang Starred: created_at (ISO) và file_id của dòng cuối.
const STAR_TOKEN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z)\|(.{1,1024})$/;

// Độ lệch (phút) của múi giờ `timeZone` tại thời điểm `ms`.
function offsetMinutes(timeZone: string, ms: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((local - Math.floor(ms / 1000) * 1000) / 60_000);
}

// SPEC-9/R-04: sửa lần cuối theo múi giờ công ty, kèm độ lệch.
function inZone(timeZone: string, iso: string | undefined): string {
  const ms = Date.parse(iso ?? '');
  const offset = offsetMinutes(timeZone, ms);
  const local = new Date(ms + offset * 60_000).toISOString().slice(0, 19);
  const abs = Math.abs(offset);
  return `${local}${offset < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

const isNotFound = (error: unknown): boolean => error instanceof DriveApiError && error.status === 404;

// DSN-3/CMP-01: đọc Drive của alias (API-01). loadOwnItem dùng chung cho mọi thao tác theo id của các task sau.
@Injectable()
export class DriveReadService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(AliasDriveRootRepository) private readonly repository: AliasDriveRootRepository,
    @Inject(CONFIG) private readonly config: { company: { timezone: string } },
    @Optional() @Inject(DriveClient) private readonly client?: DriveClient,
    @Optional() @Inject(AliasDriveRootService) private readonly roots?: AliasDriveRootService,
  ) {}

  // SPEC-9/R-03: Drive của alias đăng nhập (hub mạo danh và thư mục gốc), chọn theo phiên, không theo gì trình duyệt gửi.
  async own(accountId: string): Promise<OwnDrive> {
    const owner = await this.repository.owner(accountId);
    if (owner === null || this.roots === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    const rootId = await this.roots.ensure(accountId);
    return { ref: { flow: GOOGLE_FLOW.hub, mailbox: owner.hubAddress }, rootId };
  }

  // SPEC-9/R-03, R-11: mục không có, không mang thẻ của alias hay đang trong Trash đều nhận cùng một 404.
  async loadOwnItem(accountId: string, id: string, own?: OwnDrive): Promise<{ file: DriveFile; own: OwnDrive }> {
    const drive = own ?? (await this.own(accountId));
    const file = await this.fetchOwn(drive.ref, accountId, id);
    if (file === null || file.trashed === true) throw aliasObjectNotFound();
    return { file, own: drive };
  }

  async list(accountId: string, query: DriveListQuery): Promise<DriveList> {
    const drive = await this.own(accountId);
    switch (query.view) {
      case 'folder':
        return this.folder(accountId, drive, query);
      case 'recent':
        // SPEC-9/R-18: mọi mục của alias ngoài Trash, sửa mới nhất trước, không ưu tiên thư mục.
        return this.page(accountId, drive, `${ownerQuery(accountId)} and trashed = false`, 'modifiedTime desc', query.pageToken, []);
      case 'trash':
        // SPEC-9/R-11, DSN-3/RZ-11: Trash chỉ gồm mục alias tự chuyển vào (explicitlyTrashed).
        return this.page(accountId, drive, `${ownerQuery(accountId)} and trashed = true`, 'modifiedTime desc', query.pageToken, [], (file) => file.explicitlyTrashed === true);
      case 'starred':
        return this.starred(accountId, drive, query.pageToken);
    }
  }

  // SPEC-9/R-17: con trực tiếp ngoài Trash, thư mục trước, sắp theo cột ở server (tên theo name_natural), breadcrumb từ My Drive.
  private async folder(accountId: string, drive: OwnDrive, query: DriveListQuery): Promise<DriveList> {
    const folderId = query.folder ?? drive.rootId;
    const { file } = await this.loadOwnItem(accountId, folderId, drive);
    if (file.mimeType !== FOLDER_MIME) throw aliasObjectNotFound();
    const breadcrumb = await this.breadcrumb(accountId, drive, file);
    // SPEC-9/R-17 (SRC-1#L176): sắp theo Tên, Sửa lần cuối hoặc Cỡ; thư mục vẫn đứng trước.
    const key = query.sort === 'name' ? 'name_natural' : query.sort === 'size' ? 'quotaBytesUsed' : 'modifiedTime';
    const order = query.order ?? (query.sort === 'name' ? 'asc' : 'desc');
    const orderBy = `folder,${key}${order === 'desc' ? ' desc' : ''}`;
    const q = `${ownerQuery(accountId)} and '${escapeQueryValue(folderId)}' in parents and trashed = false`;
    return this.page(accountId, drive, q, orderBy, query.pageToken, breadcrumb);
  }

  // DSN-3/RZ-17: đi lên cha tới gốc của alias (tên My Drive) hoặc dừng ở thư mục đầu không mang thẻ; API trả đủ đường dẫn.
  private async breadcrumb(accountId: string, drive: OwnDrive, current: DriveFile): Promise<{ id: string; name: string }[]> {
    const path: { id: string; name: string }[] = [];
    let file: DriveFile | null = current;
    const seen = new Set<string>();
    while (file !== null && !seen.has(file.id)) {
      seen.add(file.id);
      if (file.id === drive.rootId) {
        path.unshift({ id: file.id, name: ROOT_NAME });
        break;
      }
      path.unshift({ id: file.id, name: file.name ?? '' });
      const parent: string | undefined = file.parents?.[0];
      file = parent === undefined ? null : await this.fetchOwn(drive.ref, accountId, parent);
    }
    return path;
  }

  private async page(
    accountId: string,
    drive: OwnDrive,
    q: string,
    orderBy: string,
    pageToken: string | undefined,
    breadcrumb: { id: string; name: string }[],
    keep: (file: DriveFile) => boolean = () => true,
  ): Promise<DriveList> {
    const result = await this.drive().listFiles(drive.ref, { q, orderBy, pageSize: PAGE_SIZE, fields: LIST_FIELDS, ...(pageToken === undefined ? {} : { pageToken }) });
    // SPEC-9/R-03: thẻ đã nằm trong truy vấn; kiểm lại trên từng mục để không lọt mục lạ.
    const files = result.files.filter((file) => isOwnedBy(file, accountId) && file.id !== drive.rootId && keep(file));
    const starred = await this.starredIds(accountId, files.map((file) => file.id));
    return { items: files.map((file) => this.item(file, starred.has(file.id))), breadcrumb, nextPageToken: result.nextPageToken ?? null };
  }

  // DSN-3/RZ-18: drive_star theo created_at mới trước, trang 100 dòng; mục mất, không mang thẻ hay trong Trash bị bỏ và dòng bị xóa.
  private async starred(accountId: string, drive: OwnDrive, pageToken: string | undefined): Promise<DriveList> {
    const cursor = pageToken === undefined ? null : STAR_TOKEN.exec(pageToken);
    if (pageToken !== undefined && cursor === null) throw new AppError(ErrorCode.BAD_REQUEST, 400);
    const rows = (
      await this.pool.query<{ file_id: string; created_at: Date }>(
        `SELECT file_id, created_at FROM drive_star WHERE account_id = $1 ${cursor === null ? '' : 'AND (created_at, file_id) < ($3::timestamptz, $4)'}
         ORDER BY created_at DESC, file_id DESC LIMIT $2`,
        cursor === null ? [accountId, PAGE_SIZE + 1] : [accountId, PAGE_SIZE + 1, cursor[1], cursor[2]],
      )
    ).rows;
    const pageRows = rows.slice(0, PAGE_SIZE);
    const items: DriveItem[] = [];
    const gone: string[] = [];
    for (const row of pageRows) {
      const file = await this.fetchOwn(drive.ref, accountId, row.file_id);
      if (file === null || file.trashed === true) gone.push(row.file_id);
      else items.push(this.item(file, true));
    }
    if (gone.length > 0) await this.pool.query('DELETE FROM drive_star WHERE account_id = $1 AND file_id = ANY($2)', [accountId, gone]);
    const last = pageRows[pageRows.length - 1];
    const next = rows.length > PAGE_SIZE && last !== undefined ? `${last.created_at.toISOString()}|${last.file_id}` : null;
    return { items, breadcrumb: [], nextPageToken: next };
  }

  private async starredIds(accountId: string, ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const result = await this.pool.query<{ file_id: string }>('SELECT file_id FROM drive_star WHERE account_id = $1 AND file_id = ANY($2)', [accountId, ids]);
    return new Set(result.rows.map((row) => row.file_id));
  }

  // Mục mang thẻ của alias, hoặc null khi không có hay không mang thẻ (SPEC-9/R-03).
  private async fetchOwn(ref: DriveRef, accountId: string, id: string): Promise<DriveFile | null> {
    try {
      const file = await this.drive().getFile(ref, id, ITEM_FIELDS);
      return isOwnedBy(file, accountId) ? file : null;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  // SPEC-9/R-04, DSN-3/RZ-04: chỉ trường cố định.
  private item(file: DriveFile, starred: boolean): DriveItem {
    const folder = file.mimeType === FOLDER_MIME;
    return {
      id: file.id,
      name: file.name ?? '',
      kind: folder ? 'folder' : 'file',
      size: folder || file.size === undefined ? null : Number(file.size),
      modifiedAt: inZone(this.config.company.timezone, file.modifiedTime),
      starred,
      shared: file.shared === true,
    };
  }

  private drive(): DriveClient {
    if (this.client === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return this.client;
  }
}
