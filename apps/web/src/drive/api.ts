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
