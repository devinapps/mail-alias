import { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { formatMb } from './validate-file-size';

interface LimitsResponse {
  attachmentPerMailBytes: number;
  driveUploadBytes: number;
  unsentUploadPerAliasBytes: number;
  driveQuotaPerAliasBytes: number;
}

export interface Limits extends LimitsResponse {
  attachmentPerMailLabel: string;
  driveUploadLabel: string;
}

// DSN-1/API-91, SPEC-4/R-08: giới hạn lấy từ backend (không hằng trong web); undefined khi chưa tải xong hoặc lỗi.
export function useLimits(): Limits | undefined {
  const [limits, setLimits] = useState<Limits | undefined>();
  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const response = await apiFetch('/api/config/limits');
        if (!response.ok) return;
        const body = (await response.json()) as LimitsResponse;
        if (current) setLimits({ ...body, attachmentPerMailLabel: formatMb(body.attachmentPerMailBytes), driveUploadLabel: formatMb(body.driveUploadBytes) });
      } catch {
        // Không có giới hạn thì UI không chặn phía client; backend vẫn kiểm.
      }
    })();
    return () => {
      current = false;
    };
  }, []);
  return limits;
}
