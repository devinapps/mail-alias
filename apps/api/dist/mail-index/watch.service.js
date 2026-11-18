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
exports.WatchService = exports.HttpGmailWatchApi = exports.WATCH_RENEW_BEFORE_MS = exports.GMAIL_WATCH_OPTIONS = exports.GMAIL_WATCH_API = exports.MAIL_INDEX_CLOCK = void 0;
const common_1 = require("@nestjs/common");
const db_module_1 = require("../db/db.module");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_auth_service_1 = require("../google/google-auth.service");
const google_flow_1 = require("../google/google-flow");
const scopes_1 = require("../google/scopes");
// PLAN-4/TK-08, DSN-1/CMP-07: đăng ký và gia hạn users.watch. DSN-1 không nêu thời hạn nên các hằng dưới đây là hiểu biết về tài liệu Gmail
// (không phải nguồn của repo): watch hết hạn sau tối đa 7 ngày và Google khuyên gọi lại mỗi ngày.
exports.MAIL_INDEX_CLOCK = Symbol('MAIL_INDEX_CLOCK');
exports.GMAIL_WATCH_API = Symbol('GMAIL_WATCH_API');
exports.GMAIL_WATCH_OPTIONS = Symbol('GMAIL_WATCH_OPTIONS');
// Gia hạn khi watch còn không quá chừng này: với watch sống 7 ngày, tức là gọi lại khoảng mỗi ngày như Google khuyên.
exports.WATCH_RENEW_BEFORE_MS = 6 * 24 * 60 * 60 * 1000;
// Cùng cách xin token và gọi HTTP như GmailMailClient (cổng mạo danh chạy ở mỗi lần xin, token không giữ lại), cho hai lời gọi còn thiếu.
let HttpGmailWatchApi = class HttpGmailWatchApi {
    auth;
    baseUrl;
    timeoutMs;
    doFetch;
    constructor(auth, options = {}) {
        this.auth = auth;
        this.baseUrl = options.baseUrl ?? gmail_mail_client_1.DEFAULT_GMAIL_BASE_URL;
        this.timeoutMs = options.timeoutMs ?? gmail_mail_client_1.DEFAULT_GMAIL_TIMEOUT_MS;
        this.doFetch = options.fetch ?? fetch;
    }
    async getProfile(ref) {
        const body = await this.call(ref, 'profile', { method: 'GET' });
        return { historyId: historyIdOf(body) };
    }
    async watch(ref, request) {
        const body = await this.call(ref, 'watch', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ topicName: request.topicName }),
        });
        const expiration = new Date(Number(body.expiration));
        if (Number.isNaN(expiration.getTime()))
            throw new gmail_mail_client_1.GmailApiError(200, 'invalid_response');
        return { historyId: historyIdOf(body), expiration };
    }
    async call(ref, path, init) {
        const token = await this.auth.getAccessToken({ flow: ref.flow, mailbox: ref.mailbox, scope: scopes_1.GOOGLE_SCOPES.gmail_modify });
        let status;
        let text;
        try {
            const response = await this.doFetch(`${this.baseUrl}/gmail/v1/users/me/${path}`, {
                ...init,
                headers: { ...init.headers, authorization: `Bearer ${token}` },
                // Không theo chuyển hướng: Authorization không được đi sang địa chỉ khác.
                redirect: 'error',
                signal: AbortSignal.timeout(this.timeoutMs),
            });
            status = response.status;
            text = await response.text();
        }
        catch (error) {
            const name = error?.name;
            throw new gmail_mail_client_1.GmailApiError(0, name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network_error');
        }
        // Không đưa thân phản hồi vào lỗi (có thể mang dữ liệu hộp thư, SPEC-4/R-17).
        if (status < 200 || status >= 300)
            throw new gmail_mail_client_1.GmailApiError(status, `http_${status}`);
        try {
            const parsed = JSON.parse(text);
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed))
                return parsed;
        }
        catch {
            // rơi xuống invalid_response
        }
        throw new gmail_mail_client_1.GmailApiError(status, 'invalid_response');
    }
};
exports.HttpGmailWatchApi = HttpGmailWatchApi;
exports.HttpGmailWatchApi = HttpGmailWatchApi = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(google_auth_service_1.GoogleAuthService)),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(gmail_mail_client_1.GMAIL_MAIL_CLIENT_OPTIONS)),
    __metadata("design:paramtypes", [Object, Object])
], HttpGmailWatchApi);
function historyIdOf(body) {
    const value = body.historyId;
    const text = typeof value === 'number' ? String(value) : value;
    if (typeof text !== 'string' || !/^\d{1,19}$/.test(text))
        throw new gmail_mail_client_1.GmailApiError(200, 'invalid_response');
    return text;
}
let WatchService = class WatchService {
    pool;
    api;
    options;
    clock;
    constructor(pool, api, options, clock) {
        this.pool = pool;
        this.api = api;
        this.options = options;
        this.clock = clock;
    }
    // Đăng ký watch cho hub chưa có, gia hạn khi sắp hết hạn. Chỉ ghi watch_expires_at: historyId mà users.watch trả KHÔNG thay mốc đã lưu
    // (thư tới giữa mốc đã lưu và mốc của watch sẽ bị bỏ sót), nên hub phải có mốc từ đồng bộ toàn hub trước (SyncService).
    async renewIfDue(hub) {
        const topicName = this.options.topicName;
        if (topicName === undefined || topicName === '')
            return 'no_topic';
        const { rows } = await this.pool.query('SELECT watch_expires_at FROM mail_sync_cursor WHERE hub_id = $1', [hub.id]);
        const cursor = rows[0];
        if (!cursor)
            throw new Error('Hub chưa có mốc history: đồng bộ toàn hub trước khi đăng ký users.watch');
        const now = this.clock.now();
        if (cursor.watch_expires_at !== null && cursor.watch_expires_at.getTime() - now.getTime() > exports.WATCH_RENEW_BEFORE_MS)
            return 'not_due';
        const { expiration } = await this.api.watch({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub.address }, { topicName });
        await this.pool.query('UPDATE mail_sync_cursor SET watch_expires_at = $2, updated_at = $3 WHERE hub_id = $1', [hub.id, expiration, now]);
        return 'renewed';
    }
};
exports.WatchService = WatchService;
exports.WatchService = WatchService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(exports.GMAIL_WATCH_API)),
    __param(2, (0, common_1.Inject)(exports.GMAIL_WATCH_OPTIONS)),
    __param(3, (0, common_1.Inject)(exports.MAIL_INDEX_CLOCK)),
    __metadata("design:paramtypes", [Function, Object, Object, Object])
], WatchService);
