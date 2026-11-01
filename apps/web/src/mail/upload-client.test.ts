import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MailApiError } from './api';
import { CHUNK_BYTES, createUpload, fetchUploadOffset, sendChunks } from './upload-client';

const json = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('upload client', () => {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('SPEC-3/AC-42: HEAD lấy offset đã có rồi PATCH chỉ phần còn lại từ offset đó', async () => {
    const file = new File([new Uint8Array(CHUNK_BYTES * 2 + 5)], 'big.bin');
    fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method === 'HEAD') return json(200, undefined, { 'Upload-Offset': String(CHUNK_BYTES) });
      const sent = (init?.body as Blob).size;
      const from = Number((init?.headers as Record<string, string>)['Upload-Offset']);
      return json(200, { offset: from + sent });
    });
    const offset = await fetchUploadOffset('u1');
    expect(offset).toBe(CHUNK_BYTES);
    const progress: number[] = [];
    await sendChunks('u1', file, offset, (o) => progress.push(o));
    const patches = fetchMock.mock.calls.filter(([, init]) => init?.method === 'PATCH');
    expect(patches).toHaveLength(2);
    expect((patches[0]?.[1]?.headers as Record<string, string>)['Upload-Offset']).toBe(String(CHUNK_BYTES));
    expect((patches[0]?.[1]?.headers as Record<string, string>)['Content-Type']).toBe('application/offset+octet-stream');
    expect(progress).toEqual([CHUNK_BYTES * 2, CHUNK_BYTES * 2 + 5]);
  });

  it('SPEC-3/AC-42: POST /api/mail/uploads gửi draftId, name, size và trả uploadId, offset', async () => {
    fetchMock.mockResolvedValue(json(201, { uploadId: 'u1', offset: 0 }));
    const file = new File(['abc'], 'a.txt', { type: 'text/plain' });
    expect(await createUpload('d1', file)).toEqual({ uploadId: 'u1', offset: 0 });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ draftId: 'd1', name: 'a.txt', size: 3, contentType: 'text/plain' });
  });

  it('SPEC-3/AC-29: 413 mang details.reason thành MailApiError', async () => {
    fetchMock.mockResolvedValue(json(413, { code: 'PAYLOAD_TOO_LARGE', details: { reason: 'UNSENT_TOTAL_EXCEEDED' } }));
    const error = await createUpload('d1', new File(['a'], 'a')).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MailApiError);
    expect((error as MailApiError).details?.reason).toBe('UNSENT_TOTAL_EXCEEDED');
  });
});
