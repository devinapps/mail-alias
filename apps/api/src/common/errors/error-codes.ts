import { HttpException } from '@nestjs/common';

// SPEC-4/R-17, DSN-1/RZ-93: mã lỗi chung; người dùng chỉ nhận mã này, thông báo chuẩn và reference ID.
export const ErrorCode = {
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNPROCESSABLE_ENTITY: 'UNPROCESSABLE_ENTITY',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

// Thông báo chuẩn: câu cố định, reference ID nối sau "Mã tham chiếu: " (cùng dạng câu của SPEC-1/R-08, SPEC-4/R-11).
export const STANDARD_MESSAGE = 'Đã xảy ra lỗi.';

const CODE_BY_STATUS: Readonly<Record<number, ErrorCode>> = {
  400: ErrorCode.BAD_REQUEST,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  409: ErrorCode.CONFLICT,
  413: ErrorCode.PAYLOAD_TOO_LARGE,
  422: ErrorCode.UNPROCESSABLE_ENTITY,
  429: ErrorCode.TOO_MANY_REQUESTS,
  500: ErrorCode.INTERNAL_ERROR,
  503: ErrorCode.SERVICE_UNAVAILABLE,
};

// Trạng thái 400-499 ngoài bảng (405, 408, 415, 418, ...) là lỗi của client nên mang BAD_REQUEST; từ 500 trở lên và giá trị ngoài miền là INTERNAL_ERROR.
export function errorCodeForStatus(status: number): ErrorCode {
  const known = CODE_BY_STATUS[status];
  if (known) return known;
  return status >= 400 && status < 500 ? ErrorCode.BAD_REQUEST : ErrorCode.INTERNAL_ERROR;
}

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

// Lỗi nghiệp vụ do mã ứng dụng ném. `code` ổn định để client rẽ nhánh; `details` là JSON thuần chỉ do mã ứng dụng viết,
// không bao giờ là nội dung từ thư viện hay người dùng và không chứa bí mật. Bộ lọc đưa cả hai vào thân phản hồi;
// `details` không bao giờ vào log. Mọi loại lỗi khác vẫn chỉ nhận thân chuẩn.
export class AppError extends HttpException {
  constructor(
    readonly code: string,
    status: number,
    readonly details?: JsonValue,
  ) {
    super(code, status);
  }
}
