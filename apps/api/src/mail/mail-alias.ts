import { AppError, ErrorCode } from '../common/errors/error-codes';
import { normalizeAddress } from '../mail-index/address';

// SPEC-3/R-03, DSN-1/RZ-47: hàm kiểm địa chỉ alias dùng chung cho mọi truy vấn hộp thư và mọi kiểm quyền sở hữu (danh sách, mở, tìm, tải, đánh dấu).
// Địa chỉ thiếu, rỗng hoặc chỉ có ký tự trắng thì ném lỗi 500 (DSN-1/API-60); người gọi phải gọi hàm này TRƯỚC khi chạm Google.
// Trả địa chỉ đã normalizeAddress để so bằng sameAddress (hàm đó không trim).
export function requireAliasAddress(address: unknown): string {
  const normalized = typeof address === 'string' ? normalizeAddress(address) : '';
  if (normalized === '') throw new AppError(ErrorCode.INTERNAL_ERROR, 500);
  return normalized;
}
