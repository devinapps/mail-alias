import { AppError, ErrorCode } from '../errors/error-codes';

// SPEC-4/R-08, DSN-1/RZ-84: backend kiểm lại cùng giá trị với web; chỉ `>` là vượt (bằng giới hạn thì nhận).
export function assertWithinLimit(sizeBytes: number, limitBytes: number, reason?: string): void {
  if (sizeBytes > limitBytes) throw new AppError(ErrorCode.PAYLOAD_TOO_LARGE, 413, reason === undefined ? undefined : { reason });
}
