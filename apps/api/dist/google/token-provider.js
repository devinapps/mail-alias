"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TokenProvider = exports.DEFAULT_TOKEN_TIMEOUT_MS = exports.GoogleTokenError = void 0;
const scopes_1 = require("./scopes");
// Lỗi chỉ mang trường đã kiểm: bước, mã trạng thái HTTP của chính phản hồi mình nhận và `reason` là định danh ngắn của Google
// (ví dụ PERMISSION_DENIED, invalid_grant) để phân loại nguyên nhân. Không có message, thân phản hồi, JWT hay token của Google
// (DSN-1/IC-03, SPEC-4/R-17); không gắn `cause` vì lỗi gốc có thể mang bí mật.
class GoogleTokenError extends Error {
    code;
    step;
    status;
    reason;
    constructor(code, step, status, reason) {
        super(step === undefined ? `Google token request refused (${code})` : `Google token request failed at ${step} (${code})`);
        this.code = code;
        this.step = step;
        this.status = status;
        this.reason = reason;
        this.name = 'GoogleTokenError';
    }
}
exports.GoogleTokenError = GoogleTokenError;
exports.DEFAULT_TOKEN_TIMEOUT_MS = 10_000;
// Token còn dưới ngần này trước khi hết hạn thì coi như hết hạn: tránh trao token chết ngay khi dùng.
const EXPIRY_SKEW_MS = 60_000;
const JWT_LIFETIME_SECONDS = 300;
const MAX_RESPONSE_BYTES = 65_536;
// Google cấp token sống 3600 giây; giá trị lớn hơn bị cắt để token không nằm trong cache lâu hơn một giờ (DSN-1/IC-03: sống ngắn).
const MAX_TOKEN_LIFETIME_SECONDS = 3600;
const DEFAULT_IAM_CREDENTIALS_URL = 'https://iamcredentials.googleapis.com';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const JWT_AUDIENCE = 'https://oauth2.googleapis.com/token';
const SERVICE_ACCOUNT_SHAPE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
// Chỉ định danh ngắn của Google mới được làm `reason`: PERMISSION_DENIED, invalid_grant, ...
const SAFE_REASON = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const asciiLower = (value) => value.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
class TokenProvider {
    options;
    // Chỉ trong bộ nhớ (DSN-1/IC-03): không ghi đĩa, không log.
    cache = new Map();
    inflight = new Map();
    timeoutMs;
    iamCredentialsUrl;
    tokenUrl;
    doFetch;
    now;
    constructor(options) {
        this.options = options;
        // Thông báo không mang giá trị nhận được.
        if (typeof options.serviceAccount !== 'string' || !SERVICE_ACCOUNT_SHAPE.test(options.serviceAccount)) {
            throw new Error('TokenProvider: serviceAccount must be a service account address');
        }
        const timeoutMs = options.timeoutMs ?? exports.DEFAULT_TOKEN_TIMEOUT_MS;
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
            throw new Error('TokenProvider: timeoutMs must be a positive number');
        }
        this.timeoutMs = timeoutMs;
        this.iamCredentialsUrl = options.iamCredentialsUrl ?? DEFAULT_IAM_CREDENTIALS_URL;
        this.tokenUrl = options.tokenUrl ?? DEFAULT_TOKEN_URL;
        this.doFetch = options.fetch ?? fetch;
        this.now = options.now ?? Date.now;
    }
    // SPEC-4/R-09, DSN-1/RZ-85: cache theo hub + scope tới khi hết hạn; request đồng thời cho cùng khoá dùng chung một lần lấy.
    async getToken(request) {
        // Scope ngoài hằng duy nhất bị từ chối, không bao giờ chuyển tiếp cho Google (fail-closed).
        if (!(0, scopes_1.isGoogleScope)(request.scope))
            throw new GoogleTokenError('invalid_scope');
        if (request.fresh === true)
            return (await this.fetchToken(request.subject, request.scope)).value;
        const key = `${asciiLower(request.subject)}\n${request.scope}`;
        const cached = this.cache.get(key);
        if (cached !== undefined && this.now() < cached.expiresAt - EXPIRY_SKEW_MS)
            return cached.value;
        let pending = this.inflight.get(key);
        if (pending === undefined) {
            pending = this.fetchToken(request.subject, request.scope).then((token) => {
                this.cache.set(key, token);
                this.inflight.delete(key);
                return token;
            }, (error) => {
                this.inflight.delete(key);
                throw error;
            });
            this.inflight.set(key, pending);
        }
        return (await pending).value;
    }
    async fetchToken(subject, scope) {
        // Một hạn tổng cho cả chuỗi: mọi bước dùng chung tín hiệu này.
        const signal = AbortSignal.timeout(this.timeoutMs);
        try {
            const federated = await this.federatedToken(signal);
            const signedJwt = await this.signJwt(federated, subject, scope, signal);
            return await this.exchange(signedJwt, signal);
        }
        catch (error) {
            if (error instanceof GoogleTokenError) {
                // Chỉ các trường đã kiểm; không có message của Google, không có mailbox hay service account.
                this.options.logger.warn({ step: error.step, code: error.code, status: error.status, reason: error.reason }, 'Google token request failed');
            }
            throw error;
        }
    }
    async federatedToken(signal) {
        let onAbort;
        try {
            const value = await Promise.race([
                this.options.federatedToken(),
                new Promise((_resolve, reject) => {
                    onAbort = () => reject(new GoogleTokenError('timeout', 'federated_token'));
                    // Bước đầu của chuỗi nên tín hiệu chưa thể đã hết hạn.
                    signal.addEventListener('abort', onAbort, { once: true });
                }),
            ]);
            if (typeof value !== 'string' || value === '')
                throw new GoogleTokenError('invalid_response', 'federated_token');
            return value;
        }
        catch (error) {
            if (error instanceof GoogleTokenError)
                throw error;
            throw new GoogleTokenError('token_request_failed', 'federated_token');
        }
        finally {
            if (onAbort !== undefined)
                signal.removeEventListener('abort', onAbort);
        }
    }
    // IAM Credentials: service account ký JWT delegation (iss = service account, sub = hộp thư được mạo danh).
    async signJwt(federated, subject, scope, signal) {
        const iat = Math.floor(this.now() / 1000);
        const payload = JSON.stringify({
            iss: this.options.serviceAccount,
            sub: subject,
            scope,
            aud: JWT_AUDIENCE,
            iat,
            exp: iat + JWT_LIFETIME_SECONDS,
        });
        const url = `${this.iamCredentialsUrl}/v1/projects/-/serviceAccounts/${encodeURIComponent(this.options.serviceAccount)}:signJwt`;
        const body = await this.post('sign_jwt', url, JSON.stringify({ payload }), {
            'content-type': 'application/json',
            authorization: `Bearer ${federated}`,
        }, signal);
        const signedJwt = body.signedJwt;
        if (typeof signedJwt !== 'string' || signedJwt === '')
            throw new GoogleTokenError('invalid_response', 'sign_jwt');
        return signedJwt;
    }
    async exchange(signedJwt, signal) {
        const form = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedJwt });
        const requestedAt = this.now();
        const body = await this.post('token_exchange', this.tokenUrl, form.toString(), {
            'content-type': 'application/x-www-form-urlencoded',
        }, signal);
        const { access_token: value, expires_in: expiresIn } = body;
        if (typeof value !== 'string' || value === '')
            throw new GoogleTokenError('invalid_response', 'token_exchange');
        if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
            throw new GoogleTokenError('invalid_response', 'token_exchange');
        }
        return { value, expiresAt: requestedAt + Math.min(expiresIn, MAX_TOKEN_LIFETIME_SECONDS) * 1000 };
    }
    async post(step, url, body, headers, signal) {
        let status;
        let parsed;
        try {
            const response = await this.doFetch(url, {
                method: 'POST',
                headers,
                body,
                // Không theo chuyển hướng: Authorization không được đi sang địa chỉ khác.
                redirect: 'error',
                // Hạn tổng bao cả lúc đọc thân phản hồi.
                signal,
            });
            status = response.status;
            const text = await readLimited(response, MAX_RESPONSE_BYTES);
            parsed = text === undefined ? undefined : safeJson(text);
        }
        catch (error) {
            const name = error?.name;
            throw new GoogleTokenError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'token_request_failed', step);
        }
        const object = isRecord(parsed) ? parsed : undefined;
        if (status < 200 || status >= 300)
            throw new GoogleTokenError('token_request_failed', step, status, reasonOf(object));
        if (object === undefined)
            throw new GoogleTokenError('invalid_response', step, status);
        return object;
    }
}
exports.TokenProvider = TokenProvider;
// Đọc theo luồng và dừng ở giới hạn: thân quá lớn thì huỷ luồng (đóng kết nối) và trả undefined, không đọc hết.
async function readLimited(response, maxBytes) {
    if (response.body === null)
        return '';
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done)
            break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return undefined;
        }
        chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
}
function safeJson(text) {
    try {
        return JSON.parse(text);
    }
    catch {
        return undefined;
    }
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
// IAM Credentials trả { error: { status } }, điểm cuối OAuth trả { error: 'invalid_grant' }.
function reasonOf(body) {
    const error = body?.error;
    const candidate = isRecord(error) ? error.status : error;
    return typeof candidate === 'string' && SAFE_REASON.test(candidate) ? candidate : undefined;
}
