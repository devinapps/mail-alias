"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.assertWithinLimit = assertWithinLimit;
const error_codes_1 = require("../errors/error-codes");
// SPEC-4/R-08, DSN-1/RZ-84: backend kiểm lại cùng giá trị với web; chỉ `>` là vượt (bằng giới hạn thì nhận).
function assertWithinLimit(sizeBytes, limitBytes, reason) {
    if (sizeBytes > limitBytes)
        throw new error_codes_1.AppError(error_codes_1.ErrorCode.PAYLOAD_TOO_LARGE, 413, reason === undefined ? undefined : { reason });
}
