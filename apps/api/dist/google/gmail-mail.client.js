"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GmailMailClient = exports.GmailApiError = exports.GMAIL_BATCH_LIMIT = exports.DEFAULT_GMAIL_TIMEOUT_MS = exports.DEFAULT_GMAIL_BASE_URL = exports.GMAIL_MAIL_CLIENT_OPTIONS = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const google_auth_service_1 = require("./google-auth.service");
const scopes_1 = require("./scopes");
exports.GMAIL_MAIL_CLIENT_OPTIONS = Symbol('GMAIL_MAIL_CLIENT_OPTIONS');
exports.DEFAULT_GMAIL_BASE_URL = 'https://gmail.googleapis.com';
exports.DEFAULT_GMAIL_TIMEOUT_MS = 30_000;
// Giới hạn của Gmail cho một lệnh batch.
exports.GMAIL_BATCH_LIMIT = 100;
// Chỉ định danh ngắn của Google mới làm `reason`: notFound, rateLimitExceeded, PERMISSION_DENIED, ...
const SAFE_REASON = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
// Ký tự phá cú pháp của q (khoảng trắng, nháy, ngoặc, dấu gạch ngược) hoặc ký tự điều khiển.
const UNSAFE_QUERY_VALUE = /[\s"(){}<>\\\u0000-\u001f\u007f]/;
// Lỗi của một lời gọi Gmail, chỉ mang trường đã kiểm: `status` là mã HTTP (0 khi không có phản hồi HTTP: lỗi mạng hay hết hạn),
// `reason` là định danh ngắn (notFound, forbidden, rateLimitExceeded, ... hoặc network_error, timeout, invalid_response),
// `retryAfterSeconds` từ header Retry-After. Không có message hay thân phản hồi của Google (có thể mang nội dung thư, SPEC-4/R-17),
// không có `cause`. Client KHÔNG phân loại lỗi mức hub (DSN-1/RZ-87): người gọi tự quyết theo (status, reason).
class GmailApiError extends Error {
    status;
    reason;
    retryAfterSeconds;
    constructor(status, reason, retryAfterSeconds) {
        super(`Gmail request failed (${status} ${reason})`);
        this.status = status;
        this.reason = reason;
        this.retryAfterSeconds = retryAfterSeconds;
        this.name = 'GmailApiError';
    }
}
exports.GmailApiError = GmailApiError;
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
// Gmail trả { error: { code, message, status, errors: [{ reason }] } }.
function reasonOf(body, status) {
    const error = isRecord(body) ? body.error : undefined;
    if (isRecord(error)) {
        const first = Array.isArray(error.errors) ? error.errors[0] : undefined;
        const candidates = [isRecord(first) ? first.reason : undefined, error.status];
        for (const candidate of candidates) {
            if (typeof candidate === 'string' && SAFE_REASON.test(candidate))
                return candidate;
        }
    }
    return `http_${status}`;
}
function retryAfterOf(headers) {
    const value = headers.get('retry-after');
    if (value === null || !/^\d+$/.test(value.trim()))
        return undefined;
    return Number(value.trim());
}
function errorFrom(status, headers, text) {
    return new GmailApiError(status, reasonOf(safeJson(text), status), retryAfterOf(headers));
}
// DSN-1/CMP-05, DSN-1/IC-03: client Gmail cho mail. Mỗi lời gọi xin token theo scope từ GoogleAuthService (cổng mạo danh chạy ở MỖI lần
// xin); client không giữ token, không cache, không log. Lỗi ImpersonationDeniedError và GoogleTokenError đi qua nguyên vẹn.
// Token gắn với hộp thư được mạo danh nên mọi đường dẫn dùng `users/me`: không thể đọc hộp thư khác với hộp thư đã qua cổng.
// Mọi thao tác dùng scope gmail.modify (đủ cho list, get, history, modify, send, import và đọc send-as).
let GmailMailClient = class GmailMailClient {
    auth;
    baseUrl;
    timeoutMs;
    doFetch;
    constructor(auth, options = {}) {
        this.auth = auth;
        this.baseUrl = options.baseUrl ?? exports.DEFAULT_GMAIL_BASE_URL;
        this.timeoutMs = options.timeoutMs ?? exports.DEFAULT_GMAIL_TIMEOUT_MS;
        if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
            throw new Error('GmailMailClient: timeoutMs must be a positive number');
        }
        this.doFetch = options.fetch ?? fetch;
    }
    async listMessages(ref, options = {}) {
        const body = await this.json(ref, this.url('messages', {
            labelIds: options.labelIds,
            q: options.q,
            maxResults: options.maxResults,
            pageToken: options.pageToken,
            includeSpamTrash: options.includeSpamTrash,
        }));
        return {
            messages: body.messages ?? [],
            ...(body.nextPageToken === undefined ? {} : { nextPageToken: body.nextPageToken }),
            ...(body.resultSizeEstimate === undefined ? {} : { resultSizeEstimate: body.resultSizeEstimate }),
        };
    }
    // metadataHeaders bỏ trống thì Gmail trả mọi header.
    getMessageMetadata(ref, id, metadataHeaders) {
        return this.json(ref, this.url(`messages/${encodeURIComponent(id)}`, { format: 'metadata', metadataHeaders }));
    }
    getMessageFull(ref, id) {
        return this.json(ref, this.url(`messages/${encodeURIComponent(id)}`, { format: 'full' }));
    }
    // PLAN-4/TK-43: byte của một đính kèm (Gmail trả base64url trong JSON). Cùng cổng mạo danh như mọi lời gọi khác. Toàn bộ tệp nằm trong bộ nhớ:
    // Gmail không có dạng luồng cho endpoint này, và trần đính kèm là 25 MB.
    async getAttachment(ref, messageId, attachmentId) {
        const body = await this.json(ref, this.url(`messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`));
        if (typeof body.data !== 'string')
            throw new GmailApiError(200, 'invalid_response');
        return Buffer.from(body.data, 'base64url');
    }
    // Một lệnh batch cho mỗi nhóm tối đa 100 thư (giới hạn của Gmail); kết quả theo đúng thứ tự `ids`. Lỗi của từng thư là phần tử
    // có `error`; lệnh batch hỏng cả lệnh thì ném GmailApiError.
    async batchGetMetadata(ref, ids, metadataHeaders) {
        const results = [];
        for (let start = 0; start < ids.length; start += exports.GMAIL_BATCH_LIMIT) {
            results.push(...(await this.batchChunk(ref, ids.slice(start, start + exports.GMAIL_BATCH_LIMIT), metadataHeaders)));
        }
        return results;
    }
    listHistory(ref, options) {
        return this.json(ref, this.url('history', {
            startHistoryId: options.startHistoryId,
            historyTypes: options.historyTypes,
            labelId: options.labelId,
            maxResults: options.maxResults,
            pageToken: options.pageToken,
        }));
    }
    modifyMessage(ref, id, options) {
        return this.json(ref, this.url(`messages/${encodeURIComponent(id)}/modify`), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ addLabelIds: options.addLabelIds ?? [], removeLabelIds: options.removeLabelIds ?? [] }),
        });
    }
    // Gửi thư RFC 5322 thô (đã dựng sẵn) dạng upload multipart: metadata JSON rồi message/rfc822, byte nguyên vẹn.
    sendMessage(ref, raw, options = {}) {
        return this.upload(ref, 'messages/send', { uploadType: 'multipart' }, raw, {
            ...(options.threadId === undefined ? {} : { threadId: options.threadId }),
        });
    }
    importMessage(ref, raw, options = {}) {
        return this.upload(ref, 'messages/import', { uploadType: 'multipart', internalDateSource: options.internalDateSource, neverMarkSpam: options.neverMarkSpam }, raw, {
            ...(options.labelIds === undefined ? {} : { labelIds: options.labelIds }),
            ...(options.threadId === undefined ? {} : { threadId: options.threadId }),
        });
    }
    async listSendAs(ref) {
        const body = await this.json(ref, this.url('settings/sendAs'));
        return body.sendAs ?? [];
    }
    // Tìm thư theo header Message-ID trong Sent (kể cả đã vào Trash: dùng để biết một thư đã gửi hay chưa). `messageId` có hoặc không có
    // dấu ngoặc nhọn; giá trị có ký tự phá cú pháp q bị từ chối trước khi gọi Google.
    async findSentByMessageId(ref, messageId) {
        const bare = messageId.trim().replace(/^<(.*)>$/s, '$1');
        if (bare === '' || UNSAFE_QUERY_VALUE.test(bare))
            throw new RangeError('Message-ID is not a valid search value');
        const page = await this.listMessages(ref, { labelIds: ['SENT'], q: `rfc822msgid:${bare}`, includeSpamTrash: true });
        return page.messages;
    }
    url(path, query = {}) {
        return this.withQuery(`${this.baseUrl}/gmail/v1/users/me/${path}`, query);
    }
    withQuery(url, query) {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(query)) {
            if (value === undefined)
                continue;
            for (const item of typeof value === 'object' ? value : [String(value)])
                params.append(key, item);
        }
        const text = params.toString();
        return text === '' ? url : `${url}?${text}`;
    }
    async json(ref, url, init = {}) {
        const result = await this.http(ref, url, init);
        const parsed = safeJson(result.text);
        if (!isRecord(parsed))
            throw new GmailApiError(result.status, 'invalid_response');
        return parsed;
    }
    async upload(ref, path, query, raw, metadata) {
        const boundary = `mail_${(0, node_crypto_1.randomUUID)().replaceAll('-', '')}`;
        const body = Buffer.concat([
            Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
            Buffer.from(`--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n`),
            typeof raw === 'string' ? Buffer.from(raw, 'utf8') : raw,
            Buffer.from(`\r\n--${boundary}--`),
        ]);
        return this.json(ref, this.withQuery(`${this.baseUrl}/upload/gmail/v1/users/me/${path}`, query), {
            method: 'POST',
            headers: { 'content-type': `multipart/related; boundary=${boundary}` },
            body,
        });
    }
    async batchChunk(ref, ids, metadataHeaders) {
        const boundary = `batch_${(0, node_crypto_1.randomUUID)().replaceAll('-', '')}`;
        const parts = ids.map((id, index) => {
            const path = this.withQuery(`/gmail/v1/users/me/messages/${encodeURIComponent(id)}`, { format: 'metadata', metadataHeaders });
            return `--${boundary}\r\nContent-Type: application/http\r\nContent-ID: <item-${index}>\r\n\r\nGET ${path} HTTP/1.1\r\n\r\n`;
        });
        const result = await this.http(ref, `${this.baseUrl}/batch/gmail/v1`, {
            method: 'POST',
            headers: { 'content-type': `multipart/mixed; boundary=${boundary}` },
            body: `${parts.join('')}--${boundary}--\r\n`,
        });
        const answerBoundary = /boundary="?([^";\s]+)"?/i.exec(result.headers.get('content-type') ?? '')?.[1];
        if (answerBoundary === undefined)
            throw new GmailApiError(result.status, 'invalid_response');
        const answers = new Map();
        for (const segment of result.text.split(`--${answerBoundary}`).slice(1)) {
            if (segment.startsWith('--'))
                break;
            const item = parseBatchPart(segment, ids);
            if (item !== undefined)
                answers.set(item.index, item.value);
        }
        return ids.map((id, index) => answers.get(index) ?? { id, error: new GmailApiError(result.status, 'invalid_response') });
    }
    // Token xin mới ở mỗi lời gọi và chỉ sống trong phạm vi hàm này.
    async http(ref, url, init) {
        const token = await this.auth.getAccessToken({ flow: ref.flow, mailbox: ref.mailbox, scope: scopes_1.GOOGLE_SCOPES.gmail_modify });
        let status;
        let headers;
        let text;
        try {
            const response = await this.doFetch(url, {
                method: init.method ?? 'GET',
                headers: { ...init.headers, authorization: `Bearer ${token}` },
                body: init.body,
                // Không theo chuyển hướng: Authorization không được đi sang địa chỉ khác.
                redirect: 'error',
                signal: AbortSignal.timeout(this.timeoutMs),
            });
            status = response.status;
            headers = response.headers;
            text = await response.text();
        }
        catch (error) {
            const name = error?.name;
            throw new GmailApiError(0, name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error');
        }
        if (status < 200 || status >= 300)
            throw errorFrom(status, headers, text);
        return { status, headers, text };
    }
};
exports.GmailMailClient = GmailMailClient;
exports.GmailMailClient = GmailMailClient = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(google_auth_service_1.GoogleAuthService)),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(exports.GMAIL_MAIL_CLIENT_OPTIONS)),
    __metadata("design:paramtypes", [Object, Object])
], GmailMailClient);
// Một phần của phản hồi batch: header phần (Content-ID `<response-item-N>`), rồi thông điệp HTTP con (dòng trạng thái, header, thân JSON).
function parseBatchPart(segment, ids) {
    const outer = splitHead(segment.replace(/^\r?\n/, ''));
    const contentId = /^content-id:\s*<?response-item-(\d+)>?\s*$/im.exec(outer.head);
    const index = contentId === null ? undefined : Number(contentId[1]);
    const id = index === undefined ? undefined : ids[index];
    if (index === undefined || id === undefined)
        return undefined;
    const inner = splitHead(outer.body);
    const status = Number(/^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(inner.head)?.[1]);
    const headers = new Headers();
    for (const line of inner.head.split(/\r?\n/).slice(1)) {
        const colon = line.indexOf(':');
        if (colon > 0)
            headers.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
    const body = inner.body.trim();
    if (!Number.isInteger(status))
        return { index, value: { id, error: new GmailApiError(0, 'invalid_response') } };
    if (status < 200 || status >= 300)
        return { index, value: { id, error: errorFrom(status, headers, body) } };
    const parsed = safeJson(body);
    if (!isRecord(parsed))
        return { index, value: { id, error: new GmailApiError(status, 'invalid_response') } };
    return { index, value: { id, message: parsed } };
}
function splitHead(text) {
    const split = /\r?\n\r?\n/.exec(text);
    return split === null ? { head: text, body: '' } : { head: text.slice(0, split.index), body: text.slice(split.index + split[0].length) };
}
