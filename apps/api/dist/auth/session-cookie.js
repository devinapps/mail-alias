"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.clearedSessionCookie = exports.sessionCookie = exports.SESSION_COOKIE = void 0;
exports.readSessionToken = readSessionToken;
// DSN-1/DM-08: token chỉ ra client trong cookie phiên (HttpOnly, Secure, SameSite Strict). Tên cookie do người làm đặt vì
// spec không nêu; client không đọc được cookie HttpOnly nên tên không quan sát được từ giao diện.
exports.SESSION_COOKIE = 'mailalias_session';
const ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Strict';
const sessionCookie = (token, expiresAt) => `${exports.SESSION_COOKIE}=${token}; Expires=${expiresAt.toUTCString()}; ${ATTRIBUTES}`;
exports.sessionCookie = sessionCookie;
const clearedSessionCookie = () => `${exports.SESSION_COOKIE}=; Expires=${new Date(0).toUTCString()}; ${ATTRIBUTES}`;
exports.clearedSessionCookie = clearedSessionCookie;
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
