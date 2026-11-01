import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useLimits } from './use-limits';
import { validateFileSize } from './validate-file-size';

afterEach(() => vi.unstubAllGlobals());

describe('validateFileSize', () => {
  it('SPEC-4/AC-24: tệp 268 435 457 byte vượt giới hạn Drive 268 435 456 bị từ chối với thông báo nêu 256 MB', () => {
    const result = validateFileSize(268_435_457, 268_435_456);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.message).toContain('256 MB');
    expect(validateFileSize(268_435_456, 268_435_456).ok).toBe(true);
  });

  it('SPEC-4/AC-25: giới hạn 20 MB: 20 971 521 byte bị từ chối, 20 971 520 byte được nhận, thông báo nêu 20 MB', () => {
    const rejected = validateFileSize(20_971_521, 20_971_520);
    expect(rejected.ok).toBe(false);
    expect(rejected.ok === false && rejected.message).toContain('20 MB');
    expect(validateFileSize(20_971_520, 20_971_520)).toEqual({ ok: true });
  });
});

describe('useLimits', () => {
  it('SPEC-4/AC-25: lấy giới hạn từ /api/config/limits và đưa ra bằng MB', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ attachmentPerMailBytes: 20_971_520, driveUploadBytes: 268_435_456, unsentUploadPerAliasBytes: 52_428_800, driveQuotaPerAliasBytes: 10_737_418_240 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useLimits());
    await waitFor(() => expect(result.current?.attachmentPerMailBytes).toBe(20_971_520));
    expect(fetchMock).toHaveBeenCalledWith('/api/config/limits', expect.anything());
    expect(result.current?.attachmentPerMailLabel).toBe('20 MB');
    expect(result.current?.driveUploadLabel).toBe('256 MB');
  });
});
