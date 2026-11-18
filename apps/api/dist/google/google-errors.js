"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GoogleUnavailableError = exports.GoogleBadRequestError = exports.GoogleForbiddenError = exports.GoogleRateLimitError = exports.GoogleConflictError = exports.GoogleNotFoundError = exports.GoogleApiError = void 0;
exports.safeJson = safeJson;
exports.translateGoogleError = translateGoogleError;
exports.invalidResponseError = invalidResponseError;
exports.callGoogle = callGoogle;
exports.callGoogleJson = callGoogleJson;
// DSN-1/CMP-05, DSN-1/IC-06: dịch lỗi Google (Directory, Groups Settings, Gmail settings) sang lỗi có tên. Lớp client KHÔNG phân loại lỗi mức hub
// (DSN-1/RZ-87): lỗi chỉ mang (status, reason); người gọi tự quyết. Lỗi của cổng mạo danh (ImpersonationDeniedError) và của việc lấy token
// (GoogleTokenError) đi qua client nguyên vẹn, không bao giờ bị đổi thành lớp ở đây.
// Chỉ định danh ngắn của Google mới làm `reason`: notFound, duplicate, rateLimitExceeded, ... hoặc network_error, timeout, invalid_response.
const SAFE_REASON = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'quotaExceeded', 'dailyLimitExceeded']);
const MAX_DETAIL_LENGTH = 200;
// Lỗi của một lời gọi Google: `status` là mã HTTP (0 khi không có phản hồi HTTP: lỗi mạng hay hết hạn), `reason` là định danh ngắn,
// `retryAfterSeconds` từ header Retry-After. `detail` là câu thông điệp của Google đã bỏ ký tự điều khiển và cắt còn 200 ký tự, dành cho người
// gọi cần khớp câu (DSN-1/RZ-27: send-as chỉ thử lại "sendAsEmail is not a valid user or group"); nó không nằm trong `message` nên không
// vào log hay phản hồi HTTP. Directory, Groups Settings và Gmail settings không mang nội dung thư. Không có `cause`, không có thân phản hồi.
class GoogleApiError extends Error {
    status;
    reason;
    retryAfterSeconds;
    detail;
    constructor(fields) {
        super(`Google request failed (${fields.status} ${fields.reason})`);
        this.name = new.target.name;
        this.status = fields.status;
        this.reason = fields.reason;
        if (fields.retryAfterSeconds !== undefined)
            this.retryAfterSeconds = fields.retryAfterSeconds;
        if (fields.detail !== undefined)
            this.detail = fields.detail;
    }
}
exports.GoogleApiError = GoogleApiError;
// 404: tài nguyên không có (đọc lại sau khi xóa trả lỗi này là "đã mất", DSN-1/RZ-27).
class GoogleNotFoundError extends GoogleApiError {
}
exports.GoogleNotFoundError = GoogleNotFoundError;
// 409: tài nguyên đã có (không bao giờ coi là thành công, DSN-1/IC-06; người gọi tra bên giữ).
class GoogleConflictError extends GoogleApiError {
}
exports.GoogleConflictError = GoogleConflictError;
// 429, hoặc 403 với reason hạn mức (rateLimitExceeded, userRateLimitExceeded, quotaExceeded, dailyLimitExceeded).
class GoogleRateLimitError extends GoogleApiError {
}
exports.GoogleRateLimitError = GoogleRateLimitError;
// 401 và 403 còn lại: quyền hay thông tin đăng nhập bị từ chối.
class GoogleForbiddenError extends GoogleApiError {
}
exports.GoogleForbiddenError = GoogleForbiddenError;
// 400 và các 4xx còn lại: yêu cầu bị Google từ chối.
class GoogleBadRequestError extends GoogleApiError {
}
exports.GoogleBadRequestError = GoogleBadRequestError;
// 5xx, lỗi mạng, hết hạn (status 0), phản hồi không đọc được (invalid_response): Google chưa trả lời được.
class GoogleUnavailableError extends GoogleApiError {
}
exports.GoogleUnavailableError = GoogleUnavailableError;
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function safeJson(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return undefined;
    }
}
// Ký tự điều khiển (kể cả xuống dòng) thành khoảng trắng.
function withoutControlChars(text) {
    return Array.from(text, (char) => (char.codePointAt(0) < 0x20 || char === '\u007f' ? ' ' : char)).join('');
}
// Google trả { error: { code, message, status, errors: [{ reason, message }] } }.
function parseErrorBody(body) {
    const error = isRecord(body) ? body.error : undefined;
    if (!isRecord(error))
        return {};
    const first = Array.isArray(error.errors) ? error.errors[0] : undefined;
    const reason = [isRecord(first) ? first.reason : undefined, error.status].find((candidate) => typeof candidate === 'string' && SAFE_REASON.test(candidate));
    const message = typeof error.message === 'string' ? error.message : isRecord(first) && typeof first.message === 'string' ? first.message : undefined;
    const detail = message === undefined ? undefined : withoutControlChars(message).trim().slice(0, MAX_DETAIL_LENGTH);
    return { ...(reason === undefined ? {} : { reason }), ...(detail ? { detail } : {}) };
}
function retryAfterOf(headers) {
    const value = headers.get('retry-after');
    if (value === null || !/^\d+$/.test(value.trim()))
        return undefined;
    return Number(value.trim());
}
function translateGoogleError(status, headers, text) {
    const { reason = `http_${status}`, detail } = parseErrorBody(safeJson(text));
    const retryAfterSeconds = retryAfterOf(headers);
    const fields = {
        status,
        reason,
        ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
        ...(detail === undefined ? {} : { detail }),
    };
    if (status === 404)
        return new GoogleNotFoundError(fields);
    if (status === 409)
        return new GoogleConflictError(fields);
    if (status === 429 || (status === 403 && RATE_LIMIT_REASONS.has(reason)))
        return new GoogleRateLimitError(fields);
    if (status === 401 || status === 403)
        return new GoogleForbiddenError(fields);
    if (status >= 500)
        return new GoogleUnavailableError(fields);
    return new GoogleBadRequestError(fields);
}
function invalidResponseError(status) {
    return new GoogleUnavailableError({ status, reason: 'invalid_response' });
}
function transportError(error) {
    const name = error?.name;
    return new GoogleUnavailableError({ status: 0, reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error' });
}
// Một lời gọi Google: token xin mới ở MỖI lời gọi qua GoogleAuthService (cổng mạo danh chạy trước, lỗi của nó đi qua nguyên vẹn, chưa có
// yêu cầu mạng nào), token chỉ sống trong phạm vi hàm này (DSN-1/IC-03). Không theo chuyển hướng: Authorization không được đi sang địa chỉ khác.
async function callGoogle(transport, call) {
    const token = await transport.auth.getAccessToken(call.access);
    let status;
    let headers;
    let text;
    try {
        const response = await transport.doFetch(call.url, {
            method: call.method ?? 'GET',
            headers: { authorization: `Bearer ${token}`, ...(call.body === undefined ? {} : { 'content-type': 'application/json' }) },
            body: call.body === undefined ? undefined : JSON.stringify(call.body),
            redirect: 'error',
            signal: AbortSignal.timeout(transport.timeoutMs),
        });
        status = response.status;
        headers = response.headers;
        text = await response.text();
    }
    catch (error) {
        throw transportError(error);
    }
    if (status < 200 || status >= 300)
        throw translateGoogleError(status, headers, text);
    return { status, text };
}
async function callGoogleJson(transport, call, options) {
    const result = await callGoogle(transport, call);
    if (options.allowEmpty === true && result.text.trim() === '')
        return undefined;
    const parsed = safeJson(result.text);
    if (!isRecord(parsed))
        throw invalidResponseError(result.status);
    return parsed;
}
