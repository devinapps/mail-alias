import { apiFetch } from '../api/client';
import type { DriveItem } from './api';
import { formatBytes as bytes } from './DriveScreen';

// PLAN-10/TK-14: chữ tự chọn chờ owner xác nhận khi duyệt giao diện; tóm tắt theo đúng chữ SPEC-9/F-02.
export const uploadStrings = {
  newButton: 'New',
  newFolder: 'New folder',
  fileUpload: 'File upload',
  folderName: 'Untitled folder',
  title: 'Tải lên',
  dropHint: 'Thả tệp vào đây để tải lên',
  done: 'Xong',
  progress: (percent: number) => `${percent}%`,
  summary: (failed: number, total: number) => `${failed} trong ${total} lượt tải lỗi`,
  close: 'Đóng',
  errors: {
    // SPEC-9/R-07, AC-18: nêu cỡ tối đa.
    FILE_TOO_LARGE: (max: number) => `Tệp lớn hơn cỡ tối đa ${bytes(max)}.`,
    // SPEC-9/R-08, AC-21: nêu cỡ cần, chỗ còn lại, hạn mức và Trash vẫn tính.
    QUOTA_EXCEEDED: (d: { needed: number; left: number; cap: number }) =>
      `Không đủ dung lượng: cần ${bytes(d.needed)}, còn ${bytes(d.left)} trong hạn mức ${bytes(d.cap)} (mục trong Trash vẫn tính).`,
    // SPEC-9/R-08, AC-22.
    USAGE_UNAVAILABLE: 'Không kiểm được dung lượng nên chưa tải lên.',
    SIZE_MISMATCH: 'Cỡ tệp đã lưu không khớp, tệp đã bị gỡ.',
    ORG_STORAGE_FULL: 'Kho lưu trữ chung của công ty đã đầy.',
    other: 'Tải lên không thành công.',
  },
};

export type UploadRow = { key: string; name: string } & ({ status: 'uploading'; percent: number } | { status: 'done' } | { status: 'failed'; error: string });

class UploadError extends Error {}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await apiFetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => null)) as ({ code?: string; details?: Record<string, number> } & T) | null;
  if (!response.ok) {
    const e = uploadStrings.errors;
    const details = payload?.details ?? {};
    const code = payload?.code;
    throw new UploadError(
      code === 'FILE_TOO_LARGE'
        ? e.FILE_TOO_LARGE(details.max)
        : code === 'QUOTA_EXCEEDED'
          ? e.QUOTA_EXCEEDED({ needed: details.needed, left: details.left, cap: details.cap })
          : code === 'USAGE_UNAVAILABLE' || code === 'SIZE_MISMATCH' || code === 'ORG_STORAGE_FULL'
            ? e[code]
            : e.other,
    );
  }
  return payload as T;
}

// DSN-3/RZ-20: nội dung đi thẳng tới uploadUrl, không qua máy chủ app; tiến độ từ XMLHttpRequest.
function put(url: string, file: File, onProgress: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.floor((event.loaded / event.total) * 100));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new UploadError(uploadStrings.errors.other)));
    xhr.onerror = () => reject(new UploadError(uploadStrings.errors.other));
    xhr.send(file);
  });
}

// SPEC-9/R-07, R-08, R-20, F-02: mở phiên (API-08, máy chủ kiểm cỡ và hạn mức trước khi truyền), PUT, rồi API-09 xác nhận cỡ và thư mục.
export async function uploadFile(file: File, parentId: string, onProgress: (percent: number) => void): Promise<DriveItem> {
  const session = await post<{ sessionId: string; uploadUrl: string }>('/api/drive/uploads', { parentId, name: file.name, size: file.size });
  await put(session.uploadUrl, file, onProgress);
  const { item } = await post<{ item: DriveItem }>(`/api/drive/uploads/${encodeURIComponent(session.sessionId)}/complete`, {});
  return item;
}

export const uploadErrorText = (error: unknown) => (error instanceof UploadError ? error.message : uploadStrings.errors.other);

// SPEC-9/R-20: tiến độ và kết quả từng file; tóm tắt "N trong M lượt tải lỗi" khi cả lượt xong.
export function UploadPanel({ rows, onClose }: { rows: UploadRow[]; onClose: () => void }) {
  if (rows.length === 0) return null;
  const finished = rows.every((row) => row.status !== 'uploading');
  const failed = rows.filter((row) => row.status === 'failed').length;
  return (
    <section role="region" aria-label={uploadStrings.title} className="drive-upload-panel">
      <h2>{uploadStrings.title}</h2>
      <ul>
        {rows.map((row) => (
          <li key={row.key}>
            <span>{row.name}</span>{' '}
            {row.status === 'uploading' && (
              <span role="progressbar" aria-label={row.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.percent}>
                {uploadStrings.progress(row.percent)}
              </span>
            )}
            {row.status === 'done' && <span>{uploadStrings.done}</span>}
            {row.status === 'failed' && <span role="alert">{row.error}</span>}
          </li>
        ))}
      </ul>
      {finished && failed > 0 && <p role="status">{uploadStrings.summary(failed, rows.length)}</p>}
      {finished && (
        <button type="button" onClick={onClose}>
          {uploadStrings.close}
        </button>
      )}
    </section>
  );
}
