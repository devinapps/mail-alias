"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SENSITIVE_KEY_PATTERN = exports.REDACTED = void 0;
exports.createLogger = createLogger;
const pino_1 = __importDefault(require("pino"));
const address_mask_1 = require("./address-mask");
// SPEC-4/R-17, DSN-1/RZ-92, RZ-93: log JSON có cấu trúc, không bao giờ mang mật khẩu, token, bí mật hay nội dung mail.
//
// Đã che (đệ quy, không giới hạn độ sâu cố định, qua mảng, object lồng, Error và vòng tham chiếu):
//  - Giá trị của mọi khoá khớp SENSITIVE_KEY_PATTERN, không phân biệt hoa thường và kiểu viết
//    (password, Authorization, set-cookie, x-api-key, refresh_token, textBody, filename, ...).
//  - Giá trị chuỗi: cặp `key=value` với key chứa token, code, pass(word), secret, key (kể cả query string của URL),
//    `Bearer`/`Basic <credential>`, và mật khẩu trong userinfo của URL (`scheme://user:pass@host`).
//  - Chuỗi msg và các tham số định dạng của logger.info('...', arg) đi qua cùng bộ che chuỗi.
//  - Error ở bất kỳ vị trí nào chỉ còn type, code, status, referenceId; bỏ message, stack, config, response, cause.
//  - Buffer và ArrayBuffer (nội dung nhị phân của thư) bị thay bằng REDACTED; bindings của child logger (qua child()) và mixin cũng qua bộ che.
//  - Địa chỉ email trong mọi chuỗi (msg, giá trị, bindings) chỉ còn dạng che `l***@domain` (SPEC-3/R-29, address-mask.ts).
//  - Nhánh sâu hơn MAX_DEPTH bị cắt thành TRUNCATED để không tràn stack.
//
// Không che (ngoài phạm vi, không được tin là đã che):
//  - Bí mật nhúng trong chuỗi không theo dạng `key=value`, `Bearer ...` hay userinfo của URL
//    (ví dụ `password: abc`, JSON dạng chuỗi, JWT trần). Mã gọi log không được đưa nội dung mail vào msg.
//  - Giá trị nhạy cảm nằm ở khoá có tên không khớp mẫu (ví dụ `data`, `payload`) khi giá trị là chuỗi thường.
//  - Map, Set và getter ném lỗi: không được duyệt.
exports.REDACTED = '[REDACTED]';
const CIRCULAR = '[Circular]';
const TRUNCATED = '[Truncated]';
const MAX_DEPTH = 32;
// Tên trường không được vào log: mật khẩu, token, bí mật, nội dung thư/tài liệu/file (SPEC-4/R-17).
exports.SENSITIVE_KEY_PATTERN = /pass(word)?|token|secret|authorization|cookie|api[-_]?key|private[-_]?key|credential|body|subject|snippet|html|text|raw|content|attachment|file(name)?/i;
const BEARER_PATTERN = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const KEY_VALUE_PATTERN = /([\w-]*(?:token|code|pass(?:word)?|secret|key)[\w-]*)=[^&\s"';,]+/gi;
const URL_USERINFO_PATTERN = /(\/\/)[^/\s:@]+:[^@\s/]+@/g;
const SAFE_IDENTIFIER = /^[A-Za-z0-9_.-]{1,64}$/;
function scrubString(value) {
    const scrubbed = value
        .replace(BEARER_PATTERN, '$1 ' + exports.REDACTED)
        .replace(KEY_VALUE_PATTERN, '$1=' + exports.REDACTED)
        .replace(URL_USERINFO_PATTERN, '$1' + exports.REDACTED + '@');
    // SPEC-3/R-29, DSN-1/RZ-73: địa chỉ người gửi, người nhận chỉ vào log dạng che.
    return (0, address_mask_1.maskAddressesIn)(scrubbed);
}
// Chỉ type, code, status, referenceId; mọi thứ khác của lỗi (message, stack, config, response, cause) có thể mang bí mật.
function serializeError(error) {
    const response = error.response;
    const status = error.status ?? error.statusCode ?? response?.status;
    const type = error.constructor?.name;
    const out = { type: typeof type === 'string' && SAFE_IDENTIFIER.test(type) ? type : 'Error' };
    if (typeof error.code === 'number' || (typeof error.code === 'string' && SAFE_IDENTIFIER.test(error.code))) {
        out.code = error.code;
    }
    if (typeof status === 'number')
        out.status = status;
    if (typeof error.referenceId === 'string')
        out.referenceId = scrubString(error.referenceId);
    return out;
}
function redactValue(value, ancestors, depth) {
    if (typeof value === 'string')
        return scrubString(value);
    if (typeof value !== 'object' || value === null)
        return value;
    if (value instanceof Error)
        return serializeError(value);
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer)
        return exports.REDACTED;
    if (value instanceof Date)
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    if (value instanceof URL)
        return scrubString(value.href);
    if (ancestors.has(value))
        return CIRCULAR;
    if (depth >= MAX_DEPTH)
        return TRUNCATED;
    ancestors.add(value);
    try {
        if (Array.isArray(value))
            return value.map((item) => redactValue(item, ancestors, depth + 1));
        const out = {};
        for (const [key, child] of Object.entries(value)) {
            out[key] = exports.SENSITIVE_KEY_PATTERN.test(key) ? exports.REDACTED : redactValue(child, ancestors, depth + 1);
        }
        return out;
    }
    finally {
        ancestors.delete(value);
    }
}
function redact(value) {
    return redactValue(value, new WeakSet(), 0);
}
// SPEC-4/R-17: log JSON có cấu trúc, che mật khẩu, token, bí mật và nội dung mail.
function createLogger(options = {}) {
    const logger = (0, pino_1.default)({
        level: options.level ?? 'info',
        formatters: {
            log: (object) => redact(object),
        },
        hooks: {
            // Pino lấy err.message làm msg khi nhận Error ở tham số đầu; bọc thành { err } để chỉ còn bản rút gọn.
            logMethod(args, method) {
                const [first, ...rest] = args;
                const head = first instanceof Error ? { err: first } : first;
                method.apply(this, [head, ...rest].map((arg) => redact(arg)));
            },
        },
    }, options.stream ?? process.stdout);
    // Pino đặt lại formatters.bindings của child về hàm đồng nhất nên phải che bindings trước khi tạo child.
    // Child của child kế thừa thuộc tính này qua prototype.
    const createChild = logger.child;
    logger.child = function (bindings, childOptions) {
        return createChild.call(this, redact(bindings), childOptions);
    };
    return logger;
}
