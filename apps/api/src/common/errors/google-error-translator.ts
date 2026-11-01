import { GmailApiError } from '../../google/gmail-mail.client';
import { GoogleApiError } from '../../google/google-errors';
import { GoogleTokenError } from '../../google/token-provider';
import { ErrorCode } from './error-codes';

// SPEC-4/R-17, DSN-1/RZ-93: lỗi do Google (lời gọi Directory, Groups Settings, Gmail hay việc lấy token) mà không service nào bắt thì ra khỏi API
// như "backend phụ thuộc chưa trả lời được": 503 SERVICE_UNAVAILABLE, cùng mã với đường các service mail tự bắt. Chỉ trạng thái và mã chung đi tiếp;
// reason, mã trạng thái của Google và thân phản hồi không bao giờ vào thân phản hồi (mô tả chi tiết cho admin nằm ở explainGoogleFailure, không ở đây).
export interface TranslatedGoogleError {
  status: 503;
  code: typeof ErrorCode.SERVICE_UNAVAILABLE;
}

export function isGoogleFailure(exception: unknown): boolean {
  try {
    return exception instanceof GoogleApiError || exception instanceof GmailApiError || exception instanceof GoogleTokenError;
  } catch {
    // Proxy có trap getPrototypeOf ném lỗi: không phải lỗi Google, bộ lọc vẫn trả 500 chuẩn.
    return false;
  }
}

export function translateGoogleFailure(exception: unknown): TranslatedGoogleError | undefined {
  return isGoogleFailure(exception) ? { status: 503, code: ErrorCode.SERVICE_UNAVAILABLE } : undefined;
}
