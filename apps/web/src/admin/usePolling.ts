import { useCallback, useEffect, useRef, useState } from 'react';

// SPEC-6/R-25, PLAN-7/RZ-29: hỏi lại job hay đợt gửi theo chu kỳ cho tới khi xong.
// - `stopped`: 5 lần hỏi lỗi liên tiếp (lỗi mạng hay lỗi máy chủ), trang hiện UI-62 kèm "Thử lại" (`retry()` hỏi lại ngay).
// - `not_found`: server trả 404, ngừng ngay, trang hiện UI-63.
export type PollingFailure = 'stopped' | 'not_found';

export interface Polling<T> {
  data: T | null;
  failure: PollingFailure | null;
  retry: () => void;
}

export const MAX_CONSECUTIVE_ERRORS = 5;

const isNotFound = (error: unknown) => typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 404;

// `fetcher` phải ổn định (useCallback theo mã job hay đợt gửi): đổi fetcher là bắt đầu hỏi lại từ đầu; `null` thì không hỏi.
export function usePolling<T>(fetcher: (() => Promise<T>) | null, intervalMs: number, isDone: (value: T) => boolean): Polling<T> {
  const [data, setData] = useState<T | null>(null);
  const [failure, setFailure] = useState<PollingFailure | null>(null);
  const [round, setRound] = useState(0);
  const isDoneRef = useRef(isDone);
  isDoneRef.current = isDone;
  const lastFetcher = useRef(fetcher);

  useEffect(() => {
    if (fetcher === null) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let errors = 0;
    setFailure(null);
    // Đổi sang job hay đợt gửi khác thì bỏ dữ liệu cũ; "Thử lại" giữ nguyên dữ liệu đang hiện.
    if (lastFetcher.current !== fetcher) setData(null);
    lastFetcher.current = fetcher;

    const poll = async () => {
      try {
        const value = await fetcher();
        if (!active) return;
        errors = 0;
        setData(value);
        if (isDoneRef.current(value)) return;
      } catch (error) {
        if (!active) return;
        // SPEC-6/R-25: 404 thì ngừng ngay; lỗi khác không đổi trạng thái, đủ 5 lần liên tiếp thì ngừng.
        if (isNotFound(error)) return setFailure('not_found');
        errors += 1;
        if (errors >= MAX_CONSECUTIVE_ERRORS) return setFailure('stopped');
      }
      timer = setTimeout(() => void poll(), intervalMs);
    };
    void poll();

    // SPEC-6/R-25: rời trang thì ngừng hỏi.
    return () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [fetcher, intervalMs, round]);

  const retry = useCallback(() => setRound((value) => value + 1), []);
  return { data, failure, retry };
}
