import { Inject, Injectable, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import archiver from 'archiver';
import { Readable } from 'node:stream';
import { AppError, ErrorCode } from '../../common/errors/error-codes';
import { aliasObjectNotFound } from '../../common/guards/alias-isolation.guard';
import { DriveApiError, DriveClient, type DriveFile, type DriveRef } from '../../google/drive.client';
import { LINK_SIGNING_KEY } from '../../mail/attachment-list';
import { contentDisposition } from '../../temp-files/files.controller';
import { DriveReadService, FOLDER_MIME, type OwnDrive } from '../drive-read.service';
import { escapeQueryValue, isOwnedBy, ownerQuery } from '../owner-tag';
import { DRIVE_LINK_TTL_MS, signDriveLink, verifyDriveLink, type DriveLinkMode } from './drive-link';

const GOOGLE_APPS = 'application/vnd.google-apps.';
const OCTET = 'application/octet-stream';
// DSN-3/RZ-15: Doc ra PDF, Sheet ra XLSX.
const EXPORTS: Record<string, { mimeType: string; extension: string }> = {
  'application/vnd.google-apps.document': { mimeType: 'application/pdf', extension: '.pdf' },
  'application/vnd.google-apps.spreadsheet': { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', extension: '.xlsx' },
};
// SPEC-9/R-16, DSN-3/RZ-16: danh sách cho phép xem trước; HTML, XHTML, XML, SVG không bao giờ có mặt.
const PREVIEW_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/avif', 'application/pdf', 'text/plain', 'text/csv', 'text/markdown'];
const ITEM_FIELDS = 'id,name,mimeType,parents,appProperties,trashed,size';
const ARCHIVE_NAME = 'drive.zip';
// SPEC-9/R-15: lời đề nghị mở trong trình soạn khi Google từ chối export vì cỡ (fixtures/drive-download.export-too-large.response.json).
const EXPORT_TOO_LARGE_MESSAGE = 'Tài liệu quá lớn để tải về; hãy mở trong trình soạn của Google.';

// DSN-3/RZ-16: so sau khi bỏ tham số và hạ chữ.
export const normalizeMime = (mimeType: string | undefined): string => (mimeType ?? '').split(';')[0]!.trim().toLowerCase();
export const previewType = (mimeType: string | undefined): string | null => {
  const normalized = normalizeMime(mimeType);
  return PREVIEW_TYPES.includes(normalized) ? normalized : null;
};

const exportTooLarge = (): AppError => new AppError('EXPORT_TOO_LARGE', 422, { message: EXPORT_TOO_LARGE_MESSAGE });
const isExportTooLarge = (error: unknown): boolean => error instanceof DriveApiError && error.reason === 'exportSizeLimitExceeded';
const isFolder = (file: DriveFile): boolean => file.mimeType === FOLDER_MIME;
const isGoogleApp = (file: DriveFile): boolean => (file.mimeType ?? '').startsWith(GOOGLE_APPS);
// Tên mục là một đoạn đường dẫn trong tệp nén: gạch chéo trong tên không được tạo thư mục.
const segment = (name: string | undefined): string => (name ?? '').replace(/[/\\]/g, '_') || '_';

export interface DownloadLink {
  url: string;
  name: string;
  missing: { id: string; name: string }[];
}

export interface PreviewInfo {
  name: string;
  size: number | null;
  kind: string;
  previewUrl: string | null;
}

export interface ContentStream {
  headers: Record<string, string>;
  // Thân đơn (file, export, xem trước) hoặc bộ ghi tệp nén chạy vào đích.
  body: Readable | ((destination: NodeJS.WritableStream) => Promise<void>);
}

interface Entry {
  path: string;
  file: DriveFile;
}

// DSN-3/CMP-06: tải về, export, tệp nén và xem trước; mọi lượt sau kiểm sở hữu (DriveReadService.loadOwnItem), phát qua link ký (RZ-10).
@Injectable()
export class ContentService {
  constructor(
    @Inject(DriveReadService) private readonly reads: DriveReadService,
    @Inject(ModuleRef) private readonly moduleRef: ModuleRef,
    @Optional() @Inject(DriveClient) private readonly client?: DriveClient,
  ) {}

  // DSN-3/API-10. SPEC-9/R-03: mục nào không thuộc alias (hay trong Trash) thì cả yêu cầu là 404.
  async createDownload(accountId: string, ids: string[]): Promise<DownloadLink> {
    const own = await this.reads.own(accountId);
    const unique = [...new Set(ids)];
    const files: DriveFile[] = [];
    for (const id of unique) files.push((await this.reads.loadOwnItem(accountId, id, own)).file);
    const single = files.length === 1 ? files[0]! : undefined;
    if (single !== undefined && !isFolder(single)) {
      const target = EXPORTS[single.mimeType ?? ''];
      if (target !== undefined) {
        // SPEC-9/R-15: Google từ chối export vì cỡ thì báo ngay, trước khi phát link.
        try {
          await (await this.drive().exportFile(own.ref, single.id, target.mimeType)).body.cancel();
        } catch (error) {
          if (isExportTooLarge(error)) throw exportTooLarge();
          throw error;
        }
        return this.link(accountId, [single.id], 'export', `${single.name ?? ''}${target.extension}`, []);
      }
      if (!isGoogleApp(single)) return this.link(accountId, [single.id], 'download', single.name ?? '', []);
    }
    // SPEC-9/R-15: thư mục và nhiều mục thành một tệp nén; mục không đưa vào được thì báo trong `missing`.
    const missing: { id: string; name: string }[] = [];
    for (const entry of await this.entries(own, accountId, files)) {
      if (!(await this.archivable(own.ref, entry.file))) missing.push({ id: entry.file.id, name: entry.file.name ?? '' });
    }
    const name = single !== undefined && isFolder(single) ? `${segment(single.name)}.zip` : ARCHIVE_NAME;
    return this.link(accountId, files.map((file) => file.id), 'archive', name, missing);
  }

  // DSN-3/API-12. SPEC-9/R-16: previewUrl chỉ cho loại trong danh sách cho phép.
  async preview(accountId: string, id: string): Promise<PreviewInfo> {
    const { file } = await this.reads.loadOwnItem(accountId, id);
    const type = isFolder(file) ? null : previewType(file.mimeType);
    return {
      name: file.name ?? '',
      size: file.size === undefined ? null : Number(file.size),
      kind: normalizeMime(file.mimeType),
      previewUrl: type === null ? null : this.link(accountId, [file.id], 'preview', file.name ?? '', []).url,
    };
  }

  // DSN-3/API-11, RZ-10: chữ ký sai hay alias khác là 404; đúng alias mà quá hạn là 410.
  async open(accountId: string, token: string): Promise<ContentStream> {
    const verdict = verifyDriveLink(this.key(), token, Date.now());
    if (verdict.kind === 'invalid' || verdict.claims.aliasId !== accountId) throw aliasObjectNotFound();
    if (verdict.kind === 'expired') throw new AppError('GONE', 410);
    const { fileIds, mode } = verdict.claims;
    const own = await this.reads.own(accountId);
    // SPEC-9/R-03, R-11: kiểm sở hữu lại lúc phát; mục đã vào Trash hay mất thẻ sau khi ký là 404.
    const files: DriveFile[] = [];
    for (const id of fileIds) files.push((await this.reads.loadOwnItem(accountId, id, own)).file);
    if (mode === 'archive') return this.archive(own, accountId, files);
    const file = files[0]!;
    if (isFolder(file)) throw aliasObjectNotFound();
    return this.single(own.ref, file, mode);
  }

  private async single(ref: DriveRef, file: DriveFile, mode: Exclude<DriveLinkMode, 'archive'>): Promise<ContentStream> {
    const name = file.name ?? '';
    // DSN-3/RZ-16: Content-Type cố định theo danh sách, không lấy của Google; nosniff; inline chỉ cho loại xem trước.
    const base = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' };
    if (mode === 'export') {
      const target = EXPORTS[file.mimeType ?? ''];
      if (target === undefined) throw aliasObjectNotFound();
      let content;
      try {
        content = await this.drive().exportFile(ref, file.id, target.mimeType);
      } catch (error) {
        if (isExportTooLarge(error)) throw exportTooLarge();
        throw error;
      }
      return { headers: { ...base, 'Content-Type': target.mimeType, 'Content-Disposition': contentDisposition(`${name}${target.extension}`) }, body: Readable.fromWeb(content.body as never) };
    }
    if (isGoogleApp(file)) throw aliasObjectNotFound();
    const type = mode === 'preview' ? previewType(file.mimeType) : OCTET;
    if (type === null) throw aliasObjectNotFound();
    const content = await this.drive().downloadFile(ref, file.id);
    const disposition = contentDisposition(name);
    return {
      headers: {
        ...base,
        'Content-Type': type,
        'Content-Disposition': mode === 'preview' ? disposition.replace(/^attachment/, 'inline') : disposition,
        ...(file.size === undefined ? {} : { 'Content-Length': String(Number(file.size)) }),
      },
      body: Readable.fromWeb(content.body as never),
    };
  }

  // DSN-3/RZ-15, DEC-04: nén stream bằng archiver, từng mục một; mục lỗi lúc phát bị bỏ (đã báo trong `missing` khi tạo link).
  private async archive(own: OwnDrive, accountId: string, files: DriveFile[]): Promise<ContentStream> {
    const entries = await this.entries(own, accountId, files);
    const name = files.length === 1 && isFolder(files[0]!) ? `${segment(files[0]!.name)}.zip` : ARCHIVE_NAME;
    const write = async (destination: NodeJS.WritableStream): Promise<void> => {
      const zip = archiver('zip', { zlib: { level: 6 } });
      zip.pipe(destination);
      for (const entry of entries) {
        if (isFolder(entry.file)) {
          zip.append(Buffer.alloc(0), { name: entry.path });
          continue;
        }
        const body = await this.entryContent(own.ref, entry.file);
        if (body === null) continue;
        await new Promise<void>((resolve, reject) => {
          zip.once('entry', () => resolve());
          zip.once('error', reject);
          zip.append(body, { name: entry.path });
        });
      }
      await zip.finalize();
    };
    return { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': contentDisposition(name), 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }, body: write };
  }

  private async entryContent(ref: DriveRef, file: DriveFile): Promise<Readable | null> {
    try {
      const target = EXPORTS[file.mimeType ?? ''];
      if (target !== undefined) return Readable.fromWeb((await this.drive().exportFile(ref, file.id, target.mimeType)).body as never);
      if (isGoogleApp(file)) return null;
      return Readable.fromWeb((await this.drive().downloadFile(ref, file.id)).body as never);
    } catch {
      return null;
    }
  }

  // Mục có đưa được vào tệp nén không: thư mục và file thường được; Doc, Sheet thử export (huỷ ngay); loại Google khác thì không.
  private async archivable(ref: DriveRef, file: DriveFile): Promise<boolean> {
    if (isFolder(file)) return true;
    const target = EXPORTS[file.mimeType ?? ''];
    if (target === undefined) return !isGoogleApp(file);
    try {
      await (await this.drive().exportFile(ref, file.id, target.mimeType)).body.cancel();
      return true;
    } catch {
      return false;
    }
  }

  // SPEC-9/R-15: duyệt cây chỉ qua mục mang thẻ của alias và không trashed; đường dẫn giữ cấu trúc, tên trùng trong một thư mục được đánh số.
  private async entries(own: OwnDrive, accountId: string, roots: DriveFile[]): Promise<Entry[]> {
    const result: Entry[] = [];
    const visit = async (files: DriveFile[], prefix: string, seen: Set<string>): Promise<void> => {
      const taken = new Set<string>();
      for (const file of files) {
        if (seen.has(file.id)) continue;
        const target = EXPORTS[file.mimeType ?? ''];
        const path = `${prefix}${this.unique(taken, `${segment(file.name)}${target?.extension ?? ''}`)}`;
        if (!isFolder(file)) {
          result.push({ path, file });
          continue;
        }
        result.push({ path: `${path}/`, file });
        await visit(await this.children(own.ref, accountId, file.id), `${path}/`, new Set([...seen, file.id]));
      }
    };
    await visit(roots, '', new Set());
    return result;
  }

  private unique(taken: Set<string>, name: string): string {
    let candidate = name;
    for (let n = 1; taken.has(candidate.toLowerCase()); n += 1) {
      const dot = name.lastIndexOf('.');
      candidate = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
    }
    taken.add(candidate.toLowerCase());
    return candidate;
  }

  private async children(ref: DriveRef, accountId: string, folderId: string): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    const q = `${ownerQuery(accountId)} and '${escapeQueryValue(folderId)}' in parents and trashed = false`;
    let pageToken: string | undefined;
    do {
      const page = await this.drive().listFiles(ref, { q, orderBy: 'folder,name_natural', pageSize: 100, fields: `nextPageToken,files(${ITEM_FIELDS})`, ...(pageToken === undefined ? {} : { pageToken }) });
      // SPEC-9/R-15, AC-88: kiểm lại thẻ và Trash trên từng mục, không chỉ tin truy vấn.
      files.push(...page.files.filter((file) => isOwnedBy(file, accountId) && file.trashed !== true));
      pageToken = page.nextPageToken;
    } while (pageToken !== undefined);
    return files;
  }

  private link(accountId: string, fileIds: string[], mode: DriveLinkMode, name: string, missing: { id: string; name: string }[]): DownloadLink {
    const token = signDriveLink(this.key(), { aliasId: accountId, fileIds, mode, exp: Date.now() + DRIVE_LINK_TTL_MS });
    return { url: `/api/drive/content/${token}`, name, missing };
  }

  // DSN-3/RZ-10: cùng khóa ký với link tải đính kèm (DSN-1/RZ-64, mail.signing_key_param), lấy từ MailModule lúc dùng để worker (không có MailModule) không cần.
  private key(): string {
    try {
      return this.moduleRef.get<string>(LINK_SIGNING_KEY, { strict: false });
    } catch {
      throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    }
  }

  private drive(): DriveClient {
    if (this.client === undefined) throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, 503);
    return this.client;
  }
}
