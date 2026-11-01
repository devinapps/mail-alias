import { mailFetch } from './api';

// Tải lên tiếp tục được (DSN-1/API-71..74, SPEC-3/R-19). Mỗi PATCH gửi một đoạn để có tiến độ và để ngắt thì tải tiếp từ offset server đã nhận.
export const CHUNK_BYTES = 1024 * 1024;
const STREAM_TYPE = 'application/offset+octet-stream';
const jsonHeaders = { 'content-type': 'application/json' };

export async function createDraft(): Promise<string> {
  const response = await mailFetch('/api/mail/drafts', { method: 'POST', headers: jsonHeaders, body: '{}' });
  const body = (await response.json()) as { draftId?: unknown };
  if (typeof body.draftId !== 'string') throw new Error('Phản hồi bản nháp thiếu draftId');
  return body.draftId;
}

export async function createUpload(draftId: string, file: File): Promise<{ uploadId: string; offset: number }> {
  const response = await mailFetch('/api/mail/uploads', {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ draftId, name: file.name, size: file.size, ...(file.type === '' ? {} : { contentType: file.type }) }),
  });
  const body = (await response.json()) as { uploadId?: unknown; offset?: unknown };
  if (typeof body.uploadId !== 'string' || typeof body.offset !== 'number') throw new Error('Phản hồi tải lên sai hình dạng');
  return { uploadId: body.uploadId, offset: body.offset };
}

const uploadPath = (uploadId: string) => `/api/mail/uploads/${encodeURIComponent(uploadId)}`;

// HEAD trả số byte server đã nhận, nơi tải tiếp.
export async function fetchUploadOffset(uploadId: string): Promise<number> {
  const response = await mailFetch(uploadPath(uploadId), { method: 'HEAD' });
  const offset = Number(response.headers.get('Upload-Offset'));
  if (!Number.isInteger(offset) || offset < 0) throw new Error('Phản hồi thiếu Upload-Offset');
  return offset;
}

// `stopped` trả true (tệp đã bị gỡ) thì dừng giữa hai đoạn.
export async function sendChunks(uploadId: string, file: File, from: number, onProgress: (offset: number) => void, stopped: () => boolean = () => false): Promise<void> {
  let offset = from;
  while (offset < file.size && !stopped()) {
    const response = await mailFetch(uploadPath(uploadId), {
      method: 'PATCH',
      headers: { 'Content-Type': STREAM_TYPE, 'Upload-Offset': String(offset) },
      body: file.slice(offset, offset + CHUNK_BYTES),
    });
    const body = (await response.json()) as { offset?: unknown };
    if (typeof body.offset !== 'number') throw new Error('Phản hồi tải lên thiếu offset');
    offset = body.offset;
    onProgress(offset);
  }
}

export async function deleteUpload(uploadId: string): Promise<void> {
  await mailFetch(uploadPath(uploadId), { method: 'DELETE' });
}
