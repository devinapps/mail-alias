import { apiFetch } from '../api/client';

// Lỗi Drive theo hình dạng chung: câu riêng ở `details.message`, thiếu thì dùng `message` gốc (câu chung kèm mã tham chiếu, DSN-1/RZ-93).
export class DriveApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    readonly text: string | undefined,
  ) {
    super(`Drive API trả ${status}`);
    this.name = 'DriveApiError';
  }
}

export type DriveView = 'folder' | 'recent' | 'starred' | 'trash';
export type DriveSort = 'name' | 'modifiedTime' | 'size';
export type SortOrder = 'asc' | 'desc';

export interface Crumb {
  id: string;
  name: string;
}

// DSN-3/API-01, SPEC-9/R-04: chỉ các trường cố định, không có chủ hay người sửa cuối.
export interface DriveItem {
  id: string;
  name: string;
  kind: string;
  size: number | null;
  modifiedAt: string;
  starred: boolean;
  shared: boolean;
  location?: Crumb[];
}

export interface DrivePage {
  items: DriveItem[];
  breadcrumb: Crumb[];
  nextPageToken: string | null;
}

export type DriveUsage = { usedBytes: number; capBytes: number } | { unavailable: true };

async function get<T>(path: string): Promise<T> {
  const response = await apiFetch(path);
  const payload = (await response.json().catch(() => null)) as { code?: string; message?: string; details?: { message?: string } } | null;
  if (!response.ok) throw new DriveApiError(response.status, payload?.code, payload?.details?.message ?? payload?.message);
  return payload as T;
}

export interface ListQuery {
  view: DriveView;
  folder?: string;
  sort?: DriveSort;
  order?: SortOrder;
  pageToken?: string;
}

// DSN-3/API-01.
export function fetchItems(query: ListQuery): Promise<DrivePage> {
  const params = new URLSearchParams({ view: query.view });
  if (query.folder !== undefined) params.set('folder', query.folder);
  if (query.sort !== undefined) params.set('sort', query.sort);
  if (query.order !== undefined) params.set('order', query.order);
  if (query.pageToken !== undefined) params.set('pageToken', query.pageToken);
  return get<DrivePage>(`/api/drive/items?${params}`);
}

// DSN-3/API-02: kết quả kèm `location`, không có breadcrumb.
export async function searchItems(q: string, pageToken?: string): Promise<DrivePage> {
  const params = new URLSearchParams({ q });
  if (pageToken !== undefined) params.set('pageToken', pageToken);
  const page = await get<{ items: DriveItem[]; nextPageToken: string | null }>(`/api/drive/search?${params}`);
  return { items: page.items, breadcrumb: [], nextPageToken: page.nextPageToken };
}

// DSN-3/API-03: lỗi đọc cũng coi là không biết dung lượng (SPEC-9/R-09).
export async function fetchUsage(): Promise<DriveUsage> {
  try {
    return await get<DriveUsage>('/api/drive/usage');
  } catch {
    return { unavailable: true };
  }
}

// Thao tác ghi: lỗi theo cùng hình dạng như `get`.
export async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init = body === undefined ? { method } : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const response = await apiFetch(path, init);
  const payload = (await response.json().catch(() => null)) as { code?: string; message?: string; details?: { message?: string } } | null;
  if (!response.ok) throw new DriveApiError(response.status, payload?.code, payload?.details?.message ?? payload?.message);
  return payload as T;
}

export interface BulkResult {
  done: string[];
  failed: { id: string; code: string }[];
  restoredToRoot: string[];
}

// DSN-3/API-05.
export const updateItem = (id: string, change: { name?: string; starred?: boolean; parentId?: string }) =>
  send<{ item: DriveItem }>('PATCH', `/api/drive/items/${encodeURIComponent(id)}`, change);
// DSN-3/API-06.
export const trashItems = (ids: string[]) => send<BulkResult>('POST', '/api/drive/items/trash', { ids });
export const restoreItems = (ids: string[]) => send<BulkResult>('POST', '/api/drive/items/restore', { ids });
// DSN-3/API-07: id không thấy cũng nằm trong `done`.
export const deleteForever = (ids: string[]) => send<{ done: string[] }>('POST', '/api/drive/items/delete-forever', { ids });

// DSN-3/API-10, SPEC-9/R-15: một mục hay nhiều mục (tệp nén); `missing` là mục không đưa vào được.
export interface DownloadLink {
  url: string;
  name: string;
  missing: { id: string; name: string }[];
}
export const requestDownload = (ids: string[]) => send<DownloadLink>('POST', '/api/drive/downloads', { ids });

// DSN-3/API-12: previewUrl null khi loại không xem trước (SPEC-9/R-16).
export interface DrivePreview {
  name: string;
  size: number | null;
  kind: string;
  previewUrl: string | null;
}
export const fetchPreview = (id: string) => get<DrivePreview>(`/api/drive/items/${encodeURIComponent(id)}/preview`);

// DSN-3/API-13.
export type ShareRole = 'reader' | 'commenter' | 'writer';
export interface Permission {
  id: string;
  email: string | null;
  role: string;
  isOwner: boolean;
}
export interface PermissionList {
  permissions: Permission[];
  emailSent: boolean;
}
const permissionsPath = (id: string) => `/api/drive/items/${encodeURIComponent(id)}/permissions`;
export const fetchPermissions = (id: string) => get<PermissionList>(permissionsPath(id));
export const sharePermission = (id: string, share: { email: string; role: ShareRole; note: string }) =>
  send<PermissionList>('POST', permissionsPath(id), share);
export const removePermission = (id: string, permissionId: string) =>
  send<PermissionList>('DELETE', `${permissionsPath(id)}/${encodeURIComponent(permissionId)}`);
