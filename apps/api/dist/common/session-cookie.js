"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearedSessionCookie = exports.sessionCookie = exports.SESSION_COOKIE = void 0;
exports.setSessionCookie = setSessionCookie;
exports.clearSessionCookie = clearSessionCookie;
exports.readSessionToken = readSessionToken;
// DSN-1/DM-08: token chỉ ra client trong cookie phiên (HttpOnly, Secure, SameSite Strict). Tên cookie do người làm đặt vì
// spec không nêu; client không đọc được cookie HttpOnly nên tên không quan sát được từ giao diện.
exports.SESSION_COOKIE = 'mailalias_session';
// SPEC-4/R-15, DSN-1/RZ-91: nơi duy nhất định nghĩa thuộc tính cookie phiên; HttpOnly để script của trang không đọc được token,
// SameSite=Strict, Path=/. Secure luôn bật, chỉ tắt khi môi trường không phải HTTPS gọi rõ `secure: false`.
const attributes = (options) => ['Path=/', 'HttpOnly', ...(options.secure === false ? [] : ['Secure']), 'SameSite=Strict'].join('; ');
const sessionCookie = (token, expiresAt, options = {}) => `${exports.SESSION_COOKIE}=${token}; Expires=${expiresAt.toUTCString()}; ${attributes(options)}`;
exports.sessionCookie = sessionCookie;
const clearedSessionCookie = (options = {}) => (0, exports.sessionCookie)('', new Date(0), options);
exports.clearedSessionCookie = clearedSessionCookie;
function setSessionCookie(response, token, expiresAt, options = {}) {
    response.setHeader('Set-Cookie', (0, exports.sessionCookie)(token, expiresAt, options));
}
function clearSessionCookie(response, options = {}) {
    response.setHeader('Set-Cookie', (0, exports.clearedSessionCookie)(options));
}
// SPEC-1/R-07: chỉ đọc cookie phiên của app; header Authorization và cookie khác (SSO) không bao giờ được xét.
function readSessionToken(request) {
    const header = request.headers?.cookie;
    if (typeof header !== 'string')
        return undefined;
    for (const part of header.split(';')) {
        const separator = part.indexOf('=');
        if (separator !== -1 && part.slice(0, separator).trim() === exports.SESSION_COOKIE)
            return part.slice(separator + 1).trim();
    }
    return undefined;
}
