"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppError = exports.STANDARD_MESSAGE = exports.ErrorCode = void 0;
exports.errorCodeForStatus = errorCodeForStatus;
const common_1 = require("@nestjs/common");
// SPEC-4/R-17, DSN-1/RZ-93: mã lỗi chung; người dùng chỉ nhận mã này, thông báo chuẩn và reference ID.
exports.ErrorCode = {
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
};
// Thông báo chuẩn: câu cố định, reference ID nối sau "Mã tham chiếu: " (cùng dạng câu của SPEC-1/R-08, SPEC-4/R-11).
exports.STANDARD_MESSAGE = 'Đã xảy ra lỗi.';
const CODE_BY_STATUS = {
    400: exports.ErrorCode.BAD_REQUEST,
    401: exports.ErrorCode.UNAUTHORIZED,
    403: exports.ErrorCode.FORBIDDEN,
    404: exports.ErrorCode.NOT_FOUND,
    409: exports.ErrorCode.CONFLICT,
    413: exports.ErrorCode.PAYLOAD_TOO_LARGE,
    422: exports.ErrorCode.UNPROCESSABLE_ENTITY,
    429: exports.ErrorCode.TOO_MANY_REQUESTS,
    500: exports.ErrorCode.INTERNAL_ERROR,
    503: exports.ErrorCode.SERVICE_UNAVAILABLE,
};
// Trạng thái 400-499 ngoài bảng (405, 408, 415, 418, ...) là lỗi của client nên mang BAD_REQUEST; từ 500 trở lên và giá trị ngoài miền là INTERNAL_ERROR.
function errorCodeForStatus(status) {
    const known = CODE_BY_STATUS[status];
    if (known)
        return known;
    return status >= 400 && status < 500 ? exports.ErrorCode.BAD_REQUEST : exports.ErrorCode.INTERNAL_ERROR;
}
// Lỗi nghiệp vụ do mã ứng dụng ném. `code` ổn định để client rẽ nhánh; `details` là JSON thuần chỉ do mã ứng dụng viết,
// không bao giờ là nội dung từ thư viện hay người dùng và không chứa bí mật. Bộ lọc đưa cả hai vào thân phản hồi;
// `details` không bao giờ vào log. Mọi loại lỗi khác vẫn chỉ nhận thân chuẩn.
class AppError extends common_1.HttpException {
    code;
    details;
    constructor(code, status, details) {
        super(code, status);
        this.code = code;
        this.details = details;
    }
}
exports.AppError = AppError;
