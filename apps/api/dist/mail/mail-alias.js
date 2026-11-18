"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.requireAliasAddress = requireAliasAddress;
const error_codes_1 = require("../common/errors/error-codes");
const address_1 = require("../mail-index/address");
// SPEC-3/R-03, DSN-1/RZ-47: hàm kiểm địa chỉ alias dùng chung cho mọi truy vấn hộp thư và mọi kiểm quyền sở hữu (danh sách, mở, tìm, tải, đánh dấu).
// Địa chỉ thiếu, rỗng hoặc chỉ có ký tự trắng thì ném lỗi 500 (DSN-1/API-60); người gọi phải gọi hàm này TRƯỚC khi chạm Google.
// Trả địa chỉ đã normalizeAddress để so bằng sameAddress (hàm đó không trim).
function requireAliasAddress(address) {
    const normalized = typeof address === 'string' ? (0, address_1.normalizeAddress)(address) : '';
    if (normalized === '')
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.INTERNAL_ERROR, 500);
    return normalized;
}
