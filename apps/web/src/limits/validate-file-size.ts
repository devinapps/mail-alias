import { currentStrings } from '../i18n';

const MB = 1_048_576;

// Giới hạn hiện bằng MB (SPEC-4/R-08): 20 971 520 -> "20 MB".
export function formatMb(bytes: number): string {
  return `${Number((bytes / MB).toFixed(2))} MB`;
}

export type FileSizeCheck = { ok: true } | { ok: false; message: string };

// SPEC-4/R-08, DSN-1/RZ-84: từ chối trước khi tải byte nào nếu size > giới hạn; bằng giới hạn thì nhận.
export function validateFileSize(sizeBytes: number, limitBytes: number): FileSizeCheck {
  if (sizeBytes > limitBytes) return { ok: false, message: currentStrings().limits.fileTooLarge(formatMb(limitBytes)) };
  return { ok: true };
}
