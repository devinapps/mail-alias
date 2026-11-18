"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UNDO_TTL_MS = void 0;
exports.signUndoToken = signUndoToken;
exports.verifyUndoToken = verifyUndoToken;
const node_crypto_1 = require("node:crypto");
// SPEC-3/R-17, DSN-1/RZ-61: Undo token là token ký HMAC, không có bảng. Hạn 10 giây tính ở server; đúng giây thứ 10 còn dùng được.
exports.UNDO_TTL_MS = 10_000;
const mac = (key, body) => (0, node_crypto_1.createHmac)('sha256', key).update(body).digest();
function signUndoToken(key, payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}.${mac(key, body).toString('base64url')}`;
}
function parsePayload(body) {
    try {
        const value = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (typeof value !== 'object' || value === null)
            return null;
        const { aliasId, threadId, at } = value;
        if (typeof aliasId !== 'string' || typeof threadId !== 'string' || typeof at !== 'number' || !Number.isFinite(at))
            return null;
        return { aliasId, threadId, at };
    }
    catch {
        return null;
    }
}
// Token hết hạn vẫn mang payload để người gọi kiểm alias trước (token của alias khác là 404, không phải 410).
// Chữ ký kiểm trước hạn: token giả hay sai khóa luôn là invalid, không lộ rằng nó "hết hạn".
function verifyUndoToken(key, token, nowMs) {
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1])
        return { kind: 'invalid' };
    const [body, signature] = parts;
    const given = Buffer.from(signature, 'base64url');
    const expected = mac(key, body);
    if (given.length !== expected.length || !(0, node_crypto_1.timingSafeEqual)(given, expected))
        return { kind: 'invalid' };
    const payload = parsePayload(body);
    if (!payload)
        return { kind: 'invalid' };
    return nowMs - payload.at > exports.UNDO_TTL_MS ? { kind: 'expired', payload } : { kind: 'ok', payload };
}
