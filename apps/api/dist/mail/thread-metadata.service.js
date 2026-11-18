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
exports.ThreadMetadataService = exports.logger = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const thread_row_1 = require("./thread-row");
// Xuất để test bắt dòng cảnh báo thư mồ côi.
exports.logger = (0, logger_1.createLogger)().child({ component: 'mail' });
const MAX_LOGGED_ORPHAN_IDS = 5;
// SPEC-3/R-09, DSN-1/API-60: lỗi Google (hay chưa có client Google) là lỗi tạm thời 503, không bao giờ biến thành danh sách rỗng.
const unavailable = () => new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
// DSN-1/RZ-51, DEC-18: chỉ mục không lưu tiêu đề, snippet và tên người gửi nên một lệnh batch `messages.get format=metadata`
// (Subject, From) cho mọi thư cần hiện của trang lấy ba trường đó.
let ThreadMetadataService = class ThreadMetadataService {
    pool;
    client;
    // Client Gmail do GoogleModule cung cấp (nối vào ứng dụng thuộc PLAN-3): chưa có thì dòng không dựng được và trả 503.
    constructor(pool, client) {
        this.pool = pool;
        this.client = client;
    }
    // Trang đầu và `newSince` dùng chung một lệnh batch. Không có hội thoại nào thì không chạm Google.
    async enrich(aliasId, alias, view, page) {
        const rows = [...page.threads, ...(page.newSince ?? [])];
        if (rows.length === 0)
            return { threads: [], ...(page.newSince ? { newSince: [] } : {}) };
        if (!this.client)
            throw unavailable();
        const hub = await this.hubAddress(aliasId);
        const { fetched, orphans } = await this.fetchMetadata(hub, [...new Set(rows.flatMap((row) => row.messageIds))]);
        const replies = view === 'inbox' ? await this.sentReplies(aliasId, [...new Set(rows.map((row) => row.threadId))]) : new Map();
        // Hội thoại mà mọi thư của alias đều mồ côi bị ẩn. nextCursor do chỉ mục quyết định nên trang ít hơn 20 dòng vẫn không lặp, không sót.
        const build = (list) => list.flatMap((row) => {
            const live = row.messageIds.filter((id) => !orphans.has(id));
            return live.length === 0 ? [] : [(0, thread_row_1.buildThreadRow)({ ...row, messageIds: live }, fetched, replies.get(row.threadId) ?? [], alias)];
        });
        return { threads: build(page.threads), ...(page.newSince ? { newSince: build(page.newSince) } : {}) };
    }
    // Hộp thư hub của alias; alias không thuộc hub nào thì không có thư để liệt kê.
    async hubAddress(aliasId) {
        const { rows } = await this.pool.query('SELECT h.address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [aliasId]);
        if (!rows[0])
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.INTERNAL_ERROR, 500);
        return rows[0].address;
    }
    // Thư mồ côi (chỉ mục còn, Gmail trả 404 cho riêng thư đó) bị bỏ qua và ghi một cảnh báo tổng mỗi trang, chỉ mang số lượng và id thư; mọi lỗi khác của
    // từng thư và lỗi cả lệnh batch là 503 (SPEC-3/R-09).
    async fetchMetadata(hub, ids) {
        const fetched = new Map();
        const orphans = new Set();
        try {
            for (const item of await this.client.batchGetMetadata({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub }, ids, thread_row_1.METADATA_HEADERS)) {
                if (!('error' in item))
                    fetched.set(item.id, item.message);
                else if (item.error.status === 404)
                    orphans.add(item.id);
                else
                    throw item.error;
            }
        }
        catch (error) {
            exports.logger.warn({ err: error }, 'Lệnh batch metadata của danh sách hội thoại thất bại');
            throw unavailable();
        }
        // Một dòng tổng mỗi trang (không phải mỗi thư mỗi lần tải): số lượng và tối đa 5 id đầu.
        if (orphans.size > 0)
            exports.logger.warn({ orphanCount: orphans.size, messageIds: [...orphans].slice(0, MAX_LOGGED_ORPHAN_IDS) }, 'Thư có trong chỉ mục nhưng Gmail không còn, bỏ qua');
        return { fetched, orphans };
    }
    // SPEC-3/AC-92: thư alias đã gửi (cờ sent_by_alias, From là alias theo RZ-45) nằm ở Sent nhưng vẫn góp tên "tôi" vào dòng Inbox
    // của hội thoại đó; không cần hỏi Google vì người gửi đã biết là alias.
    async sentReplies(aliasId, threadIds) {
        const { rows } = await this.pool.query(`SELECT m.thread_id, m.id, m.internal_date
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND s.view = 'active' AND s.sent_by_alias AND m.thread_id = ANY($2::text[])`, [aliasId, threadIds]);
        const byThread = new Map();
        for (const row of rows) {
            byThread.set(row.thread_id, [...(byThread.get(row.thread_id) ?? []), { id: row.id, internalDate: Number(row.internal_date) }]);
        }
        return byThread;
    }
};
exports.ThreadMetadataService = ThreadMetadataService;
exports.ThreadMetadataService = ThreadMetadataService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [Function, gmail_mail_client_1.GmailMailClient])
], ThreadMetadataService);
