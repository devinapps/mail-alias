"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateOutgoingHeaders = validateOutgoingHeaders;
const error_codes_1 = require("../common/errors/error-codes");
const encode_filename_1 = require("../common/mime/encode-filename");
// SPEC-3/R-24, SPEC-3/T-08, DSN-1/RZ-68: người nhận, tiêu đề và tham chiếu trả lời chứa ký tự điều khiển thì bị từ chối
// (tab được phép); tên tệp thì bỏ ký tự điều khiển thay vì từ chối. Gọi trước mọi bước gửi nên lỗi thì không gì rời hub.
// U+0000..U+0008, U+000A..U+001F, U+007F..U+009F, U+2028, U+2029 (U+0009 tab được phép).
const FORBIDDEN = /[\u0000-\u0008\u000a-\u001f\u007f-\u009f\u{2028}\u{2029}]/u;
function reject(field) {
    throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400, { field });
}
function validateOutgoingHeaders(input) {
    const fields = [
        ['to', input.to],
        ['cc', input.cc ?? []],
        ['bcc', input.bcc ?? []],
        ['subject', [input.subject]],
        ['inReplyTo', input.inReplyTo === undefined ? [] : [input.inReplyTo]],
        ['references', input.references ?? []],
    ];
    for (const [field, values] of fields) {
        if (values.some((value) => FORBIDDEN.test(value)))
            reject(field);
    }
    return { attachmentNames: (input.attachmentNames ?? []).map(encode_filename_1.sanitizeFilename) };
}
