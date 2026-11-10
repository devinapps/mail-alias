"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LINK_TTL_MS = void 0;
exports.signAttachmentLink = signAttachmentLink;
exports.verifyAttachmentLink = verifyAttachmentLink;
const node_crypto_1 = require("node:crypto");
// SPEC-3/R-20, DSN-1/RZ-64: link tải ký HMAC, không có bảng. Hạn = tạo + 300 giây; còn dùng khi now < hạn (4 phút 59 giây dùng được, 5 phút 0 giây hết hạn).
exports.LINK_TTL_MS = 300_000;
const mac = (key, body) => (0, node_crypto_1.createHmac)('sha256', key).update(body).digest();
function signAttachmentLink(key, claims) {
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${body}.${mac(key, body).toString('base64url')}`;
}
function parseClaims(body) {
    try {
        const value = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (typeof value !== 'object' || value === null)
            return null;
        const { aliasId, messageId, partId, exp } = value;
        if (typeof aliasId !== 'string' || typeof messageId !== 'string' || typeof partId !== 'string' || typeof exp !== 'number' || !Number.isFinite(exp))
            return null;
        return { aliasId, messageId, partId, exp };
    }
    catch {
        return null;
    }
}
// Như undo-token: chữ ký kiểm trước hạn (token giả luôn là invalid, không lộ "hết hạn"); token hết hạn vẫn mang claims để người gọi kiểm alias
// trước (link của alias khác là 404, không phải 410).
function verifyAttachmentLink(key, token, nowMs) {
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1])
        return { kind: 'invalid' };
    const [body, signature] = parts;
    const given = Buffer.from(signature, 'base64url');
    const expected = mac(key, body);
    if (given.length !== expected.length || !(0, node_crypto_1.timingSafeEqual)(given, expected))
        return { kind: 'invalid' };
    const claims = parseClaims(body);
    if (!claims)
        return { kind: 'invalid' };
    // SPEC-3/R-20: now < hạn.
    return nowMs < claims.exp ? { kind: 'ok', claims } : { kind: 'expired', claims };
}
