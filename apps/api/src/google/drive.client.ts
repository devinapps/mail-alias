import { Inject, Injectable, Optional } from '@nestjs/common';
import { GoogleAuthService } from './google-auth.service';
import type { GoogleFlow } from './google-flow';
import { GOOGLE_SCOPES } from './scopes';

// DSN-3/IC-08, DSN-3/DEC-01: client này chỉ xin token scope `drive.file`; `drive.readonly` giữ cho health check.
export const DRIVE_SCOPE = GOOGLE_SCOPES.drive_file;

export const DRIVE_CLIENT_OPTIONS = Symbol('DRIVE_CLIENT_OPTIONS');
export const DEFAULT_DRIVE_BASE_URL = 'https://www.googleapis.com';
export const DEFAULT_DRIVE_TIMEOUT_MS = 30_000;

const SAFE_REASON = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export interface DriveRef {
  flow: GoogleFlow;
  mailbox: string;
}

export interface DriveClientOptions {
  // Ghi đè được chỉ để test với máy chủ Drive giả cục bộ.
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

// Trường của một mục Drive; chỉ có những trường người gọi xin qua `fields`.
export interface DriveFile {
  id: string;
  name?: string;
  mimeType?: string;
  parents?: string[];
  appProperties?: Record<string, string>;
  trashed?: boolean;
  explicitlyTrashed?: boolean;
  size?: string;
  quotaBytesUsed?: string;
  createdTime?: string;
  modifiedTime?: string;
  shared?: boolean;
  // DSN-2/RZ-29: link mở tệp, gắn vào sự kiện.
  webViewLink?: string;
}

export interface DriveFileMetadata {
  name?: string;
  mimeType?: string;
  parents?: string[];
  // Giá trị null xóa khóa (files.update).
  appProperties?: Record<string, string | null>;
}

export interface DriveFileUpdate {
  name?: string;
  trashed?: boolean;
  appProperties?: Record<string, string | null>;
}

export interface DriveListOptions {
  // DSN-3/RZ-03: người gọi dựng q (gồm điều kiện thẻ) bằng hàm escape của CMP-03; client chuyển nguyên vẹn.
  q: string;
  orderBy?: string;
  pageSize?: number;
  pageToken?: string;
  fields?: string;
}

export interface DriveFilePage {
  files: DriveFile[];
  nextPageToken?: string;
}

export type DrivePermissionRole = 'owner' | 'organizer' | 'fileOrganizer' | 'writer' | 'commenter' | 'reader';

export interface DrivePermission {
  id: string;
  type?: string;
  role: DrivePermissionRole;
  emailAddress?: string;
}

export interface DriveContent {
  contentType: string;
  body: ReadableStream<Uint8Array>;
}

// Lỗi của một lời gọi Drive, chỉ mang trường đã kiểm (cùng quy ước với CalendarApiError): `status` HTTP (0 khi không có phản hồi),
// `reason` định danh ngắn (notFound, storageQuotaExceeded, exportSizeLimitExceeded, ... hoặc network_error, timeout,
// invalid_response), `retryAfterSeconds`. Không có message hay thân phản hồi của Google.
export class DriveApiError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(`Drive request failed (${status} ${reason})`);
    this.name = 'DriveApiError';
  }
}

type Query = Record<string, string | number | boolean | undefined>;

interface RequestSpec {
  method: string;
  path: string;
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
}

const DEFAULT_FILE_FIELDS = 'id,name,mimeType,parents,appProperties,trashed,explicitlyTrashed,size,quotaBytesUsed,createdTime,modifiedTime,shared';
const PERMISSION_FIELDS = 'id,type,role,emailAddress';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function reasonOf(body: unknown, status: number): string {
  const error = isRecord(body) ? body.error : undefined;
  if (isRecord(error)) {
    const first = Array.isArray(error.errors) ? (error.errors[0] as unknown) : undefined;
    for (const candidate of [isRecord(first) ? first.reason : undefined, error.status]) {
      if (typeof candidate === 'string' && SAFE_REASON.test(candidate)) return candidate;
    }
  }
  return `http_${status}`;
}

function retryAfterOf(headers: Headers): number | undefined {
  const value = headers.get('retry-after');
  return value === null || !/^\d+$/.test(value.trim()) ? undefined : Number(value.trim());
}

// DSN-3/CMP-04: client Drive API v3 qua mạo danh hub. Mỗi lời gọi xin token mới theo scope từ GoogleAuthService (cổng mạo danh chạy
// mỗi lần); token chỉ sống trong phạm vi một lời gọi và không bao giờ trả ra ngoài (DSN-3/RZ-10). Đọc lại sau ghi (DSN-3/RZ-06) là
// việc của người gọi qua getFile và listPermissions.
@Injectable()
export class DriveClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly doFetch: typeof fetch;

  constructor(
    @Inject(GoogleAuthService) private readonly auth: Pick<GoogleAuthService, 'getAccessToken'>,
    @Optional() @Inject(DRIVE_CLIENT_OPTIONS) options: DriveClientOptions = {},
  ) {
    this.baseUrl = options.baseUrl ?? DEFAULT_DRIVE_BASE_URL;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_DRIVE_TIMEOUT_MS;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) throw new Error('DriveClient: timeoutMs must be a positive number');
    this.doFetch = options.fetch ?? fetch;
  }

  async listFiles(ref: DriveRef, options: DriveListOptions): Promise<DriveFilePage> {
    const body = await this.json<{ files?: DriveFile[]; nextPageToken?: string }>(ref, {
      method: 'GET',
      path: 'files',
      query: {
        q: options.q,
        orderBy: options.orderBy,
        pageSize: options.pageSize,
        pageToken: options.pageToken,
        fields: options.fields ?? `nextPageToken,files(${DEFAULT_FILE_FIELDS})`,
      },
    });
    return { files: body.files ?? [], ...(body.nextPageToken === undefined ? {} : { nextPageToken: body.nextPageToken }) };
  }

  getFile(ref: DriveRef, fileId: string, fields: string = DEFAULT_FILE_FIELDS): Promise<DriveFile> {
    return this.json(ref, { method: 'GET', path: this.filePath(fileId), query: { fields } });
  }

  // Tạo thư mục hoặc mục chỉ có metadata.
  createFile(ref: DriveRef, metadata: DriveFileMetadata): Promise<DriveFile> {
    return this.json(ref, { method: 'POST', path: 'files', query: { fields: DEFAULT_FILE_FIELDS }, body: metadata });
  }

  updateFile(ref: DriveRef, fileId: string, update: DriveFileUpdate, move: { addParents?: string; removeParents?: string } = {}): Promise<DriveFile> {
    return this.json(ref, {
      method: 'PATCH',
      path: this.filePath(fileId),
      query: { addParents: move.addParents, removeParents: move.removeParents, fields: DEFAULT_FILE_FIELDS },
      body: update,
    });
  }

  async deleteFile(ref: DriveRef, fileId: string): Promise<void> {
    await this.request(ref, { method: 'DELETE', path: this.filePath(fileId) });
  }

  // DSN-3/RZ-15: Doc ra PDF, Sheet ra XLSX; Google từ chối vì cỡ → DriveApiError(403, 'exportSizeLimitExceeded').
  exportFile(ref: DriveRef, fileId: string, mimeType: string): Promise<DriveContent> {
    return this.stream(ref, { method: 'GET', path: `${this.filePath(fileId)}/export`, query: { mimeType } });
  }

  // DSN-3/RZ-15: nội dung file thường (`alt=media`).
  downloadFile(ref: DriveRef, fileId: string): Promise<DriveContent> {
    return this.stream(ref, { method: 'GET', path: this.filePath(fileId), query: { alt: 'media' } });
  }

  // DSN-3/RZ-13: luôn `sendNotificationEmail=false`; thư báo chia sẻ do app gửi từ alias.
  createPermission(ref: DriveRef, fileId: string, permission: { role: DrivePermissionRole; emailAddress: string }): Promise<DrivePermission> {
    return this.json(ref, {
      method: 'POST',
      path: `${this.filePath(fileId)}/permissions`,
      query: { sendNotificationEmail: false, fields: PERMISSION_FIELDS },
      body: { type: 'user', role: permission.role, emailAddress: permission.emailAddress },
    });
  }

  async listPermissions(ref: DriveRef, fileId: string): Promise<DrivePermission[]> {
    const body = await this.json<{ permissions?: DrivePermission[] }>(ref, {
      method: 'GET',
      path: `${this.filePath(fileId)}/permissions`,
      query: { fields: `permissions(${PERMISSION_FIELDS})` },
    });
    return body.permissions ?? [];
  }

  async deletePermission(ref: DriveRef, fileId: string, permissionId: string): Promise<void> {
    await this.request(ref, { method: 'DELETE', path: `${this.filePath(fileId)}/permissions/${encodeURIComponent(permissionId)}` });
  }

  // DSN-3/RZ-10: mở phiên resumable và chỉ trả URL phiên cho trình duyệt; Google buộc PUT mang đúng `size` byte.
  async startResumableUpload(ref: DriveRef, metadata: DriveFileMetadata, options: { size: number; origin: string; mimeType?: string }): Promise<{ sessionUrl: string }> {
    const response = await this.request(ref, {
      method: 'POST',
      path: 'files',
      query: { uploadType: 'resumable' },
      body: metadata,
      headers: {
        origin: options.origin,
        'x-upload-content-length': String(options.size),
        ...(options.mimeType === undefined ? {} : { 'x-upload-content-type': options.mimeType }),
      },
      upload: true,
    });
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (location === null || !/^https?:\/\//.test(location)) throw new DriveApiError(response.status, 'invalid_response');
    return { sessionUrl: location };
  }

  private filePath(fileId: string): string {
    return `files/${encodeURIComponent(fileId)}`;
  }

  private async json<T>(ref: DriveRef, spec: RequestSpec): Promise<T> {
    const response = await this.request(ref, spec);
    const parsed = safeJson(await response.text());
    if (!isRecord(parsed)) throw new DriveApiError(response.status, 'invalid_response');
    return parsed as T;
  }

  private async stream(ref: DriveRef, spec: RequestSpec): Promise<DriveContent> {
    const response = await this.request(ref, spec);
    if (response.body === null) throw new DriveApiError(response.status, 'invalid_response');
    return { contentType: response.headers.get('content-type') ?? 'application/octet-stream', body: response.body };
  }

  // Token xin mới ở mỗi lời gọi và chỉ sống trong phạm vi hàm này. Hạn giờ chỉ áp tới khi có header phản hồi, để stream tải về
  // không bị cắt giữa chừng.
  private async request(ref: DriveRef, spec: RequestSpec & { upload?: boolean }): Promise<Response> {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(spec.query ?? {})) if (value !== undefined) params.append(key, String(value));
    const search = params.toString();
    const url = `${this.baseUrl}/${spec.upload ? 'upload/' : ''}drive/v3/${spec.path}${search === '' ? '' : `?${search}`}`;
    const token = await this.auth.getAccessToken({ flow: ref.flow, mailbox: ref.mailbox, scope: DRIVE_SCOPE });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), this.timeoutMs);
    let response: Response;
    try {
      response = await this.doFetch(url, {
        method: spec.method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(spec.body === undefined ? {} : { 'content-type': 'application/json; charset=UTF-8' }),
          ...spec.headers,
        },
        body: spec.body === undefined ? undefined : JSON.stringify(spec.body),
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      throw new DriveApiError(0, name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error');
    } finally {
      clearTimeout(timer);
    }
    if (response.status < 200 || response.status >= 300) {
      const text = await response.text().catch(() => '');
      throw new DriveApiError(response.status, reasonOf(safeJson(text), response.status), retryAfterOf(response.headers));
    }
    return response;
  }
}
