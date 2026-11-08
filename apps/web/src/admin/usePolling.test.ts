import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePolling } from './usePolling';

type Job = { status: 'running' | 'done'; items: string[] };
const running: Job = { status: 'running', items: [] };
const done: Job = { status: 'done', items: ['a@example.test'] };
const isDone = (job: Job) => job.status === 'done';
const serverError = { status: 500, code: 'INTERNAL' };
const notFound = { status: 404, code: 'NOT_FOUND' };

// Cho các promise đã giải quyết chạy xong rồi mới tới lượt timer kế tiếp.
const flush = () => act(async () => {});
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('usePolling (SPEC-6/R-25)', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('SPEC-6/AC-109 một lần hỏi lỗi mạng không đổi trạng thái, lần sau trả xong thì hiện kết quả; rời trang thì không còn lời gọi', async () => {
    const fetcher = vi.fn<() => Promise<Job>>()
      .mockResolvedValueOnce(running)
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(done);
    const { result, unmount } = renderHook(() => usePolling(fetcher, 2000, isDone));
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.current.data).toEqual(running);

    await tick(2000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual(running);
    expect(result.current.failure).toBeNull();

    await tick(2000);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(result.current.data).toEqual(done);

    // Xong thì ngừng hỏi.
    await tick(10_000);
    expect(fetcher).toHaveBeenCalledTimes(3);

    // Rời trang trong lúc job còn chạy: không còn lời gọi nào.
    const second = vi.fn<() => Promise<Job>>().mockResolvedValue(running);
    const other = renderHook(() => usePolling(second, 2000, isDone));
    await flush();
    other.unmount();
    unmount();
    await tick(10_000);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('SPEC-6/AC-111 5 lần hỏi lỗi máy chủ liên tiếp thì ngừng và báo, "Thử lại" hỏi ngay; không tìm thấy thì ngừng ngay', async () => {
    const fetcher = vi.fn<() => Promise<Job>>().mockRejectedValue(serverError);
    const { result } = renderHook(() => usePolling(fetcher, 2000, isDone));
    await flush();
    for (let i = 0; i < 4; i++) {
      expect(result.current.failure).toBeNull();
      await tick(2000);
    }
    expect(fetcher).toHaveBeenCalledTimes(5);
    expect(result.current.failure).toBe('stopped');
    await tick(20_000);
    expect(fetcher).toHaveBeenCalledTimes(5);

    fetcher.mockResolvedValueOnce(running);
    act(() => result.current.retry());
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(result.current.failure).toBeNull();
    expect(result.current.data).toEqual(running);

    const missing = vi.fn<() => Promise<Job>>().mockResolvedValueOnce(running).mockRejectedValue(notFound);
    const lost = renderHook(() => usePolling(missing, 2000, isDone));
    await flush();
    await tick(2000);
    expect(missing).toHaveBeenCalledTimes(2);
    expect(lost.result.current.failure).toBe('not_found');
    await tick(20_000);
    expect(missing).toHaveBeenCalledTimes(2);
  });

  it('không có fetcher thì không hỏi', async () => {
    const { result } = renderHook(() => usePolling<Job>(null, 2000, isDone));
    await tick(10_000);
    expect(result.current.data).toBeNull();
  });
});
