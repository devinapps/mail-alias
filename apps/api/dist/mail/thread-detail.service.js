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
exports.ThreadDetailService = exports.logger = void 0;
exports.listAttachments = listAttachments;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const error_codes_1 = require("../common/errors/error-codes");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const address_1 = require("../mail-index/address");
const mail_alias_1 = require("./mail-alias");
const message_content_1 = require("./message-content");
const thread_list_repository_1 = require("./thread-list.repository");
const thread_row_1 = require("./thread-row");
// Xuất để test bắt dòng cảnh báo thư mồ côi.
exports.logger = (0, logger_1.createLogger)().child({ component: 'mail' });
// SPEC-3/R-09, DSN-1/API-61, API-62: lỗi Google (hay chưa có client Google) là lỗi tạm thời 503, không bao giờ biến thành hội thoại rỗng.
const unavailable = () => new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
// Số id thư mồ côi tối đa ghi vào dòng cảnh báo tổng.
const MAX_LOGGED_ORPHAN_IDS = 5;
const isNotFound = (error) => error instanceof gmail_mail_client_1.GmailApiError && error.status === 404;
const headerValue = (message, name) => message.payload?.headers?.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? '';
const sender = (message) => {
    const from = headerValue(message, 'From');
    return { name: (0, thread_row_1.displayName)(from), address: (0, address_1.parseAddressList)(from)[0] ?? '' };
};
const addressesOf = (message, name) => (0, address_1.parseAddressList)(headerValue(message, name));
// SPEC-3/R-20: duyệt đệ quy mọi part; partId lấy từ Gmail, thiếu thì dùng đường dẫn chỉ số.
function listAttachments(payload, path = '') {
    if (!payload)
        return [];
    const own = (0, message_content_1.isAttachment)(payload)
        ? [{ id: payload.partId ?? path, name: payload.filename ?? '', size: payload.body?.size ?? 0, mimeType: payload.mimeType ?? '' }]
        : [];
    return [...own, ...(payload.parts ?? []).flatMap((part, index) => listAttachments(part, path === '' ? `${index}` : `${path}.${index}`))];
}
// DSN-1/CMP-06, API-61, API-62. Quyền sở hữu của id đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48); dịch vụ vẫn chỉ đọc thư có
// dòng trạng thái của chính alias nên không đường nào lộ thư của alias khác.
let ThreadDetailService = class ThreadDetailService {
    accounts;
    pool;
    client;
    // Client Gmail do GoogleModule cung cấp (nối vào ứng dụng thuộc PLAN-3): chưa có thì trả 503.
    constructor(accounts, pool, client) {
        this.accounts = accounts;
        this.pool = pool;
        this.client = client;
    }
    // Thư của alias trong hội thoại ở view đang mở, từ cũ tới mới; thư `focus` hoặc mới nhất mở rộng (SPEC-3/R-09). Dựng từ thư của view theo VIEW_FILTER
    // như danh sách (purged không thuộc view nào; thư đã xóa không hiện lại ở Inbox khi có thư trả lời mới). Riêng Inbox thêm thư alias đã gửi còn hoạt động
    // (active và sent_by_alias, chủ dự án quyết, SPEC-3/AC-18: thư gửi xen vào hội thoại Inbox với nhãn Sent); số thư của dòng danh sách Inbox không đổi.
    async thread(session, threadId, view, focus) {
        // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn và lời gọi Google.
        (0, mail_alias_1.requireAliasAddress)((await this.accounts.findById(session.accountId))?.address);
        const { rows } = await this.pool.query(`SELECT m.id, m.internal_date, s.sent_by_alias, h.address AS hub
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND m.thread_id = $2 AND (${thread_list_repository_1.VIEW_FILTER[view]}${view === 'inbox' ? " OR (s.view = 'active' AND s.sent_by_alias)" : ''})
        ORDER BY m.internal_date, m.id`, [session.accountId, threadId]);
        // Không còn thư nào của alias ở view này (hội thoại chỉ có thư ở view khác, hay mất ngay sau guard) hoặc focus không phải thư của view trong hội thoại
        // này: cùng 404 (SPEC-3/R-04).
        const first = rows[0];
        if (!first)
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (focus !== undefined && !rows.some((row) => row.id === focus))
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (!this.client)
            throw unavailable();
        const ref = { flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: first.hub };
        let loaded;
        try {
            loaded = await this.load(ref, rows, focus);
        }
        catch (error) {
            exports.logger.warn({ err: error }, 'Tải hội thoại từ Google thất bại');
            throw unavailable();
        }
        // Mọi thư đều mồ côi (Gmail không còn): ẩn như danh sách (SPEC-3/R-09 phụ, chủ dự án quyết), cùng 404 với id không tồn tại.
        if (!loaded)
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        const { open, full, summary, orphans } = loaded;
        // Một dòng tổng, chỉ mang số lượng và id thư (không địa chỉ).
        if (orphans.size > 0)
            exports.logger.warn({ orphanCount: orphans.size, messageIds: [...orphans].slice(0, MAX_LOGGED_ORPHAN_IDS) }, 'Thư có trong chỉ mục nhưng Gmail không còn, bỏ qua');
        return {
            threadId,
            messages: rows
                .filter((row) => !orphans.has(row.id))
                .map((row) => {
                const base = { id: row.id, sent: row.sent_by_alias, internalDate: Number(row.internal_date) };
                if (row.id === open) {
                    return {
                        ...base,
                        expanded: true,
                        sender: sender(full),
                        snippet: full.snippet ?? '',
                        to: addressesOf(full, 'To'),
                        cc: addressesOf(full, 'Cc'),
                        date: headerValue(full, 'Date'),
                        subject: headerValue(full, 'Subject'),
                        ...(0, message_content_1.selectContent)(full),
                        attachments: listAttachments(full.payload),
                    };
                }
                const message = summary.get(row.id);
                if (!message)
                    throw new Error('Lệnh batch metadata thiếu thư');
                return { ...base, expanded: false, sender: sender(message), snippet: message.snippet ?? '' };
            }),
        };
    }
    // DSN-1/RZ-74: một messages.get format=full cho thư mở rộng và một lệnh batch metadata cho các thư thu gọn, chạy song song. Thư mồ côi (chỉ mục còn,
    // Gmail 404 cho riêng thư đó) bị bỏ; thư mở rộng mồ côi thì mở rộng chuyển sang thư còn sống mới nhất. Lỗi khác 404 của từng thư và lỗi cả batch
    // ném ra (503 ở người gọi). Trả null khi mọi thư đều mồ côi.
    async load(ref, rows, focus) {
        const wanted = focus === undefined ? rows[rows.length - 1] : rows.find((row) => row.id === focus);
        const collapsed = rows.filter((row) => row.id !== wanted.id);
        const [fullOrMissing, summaries] = await Promise.all([
            this.client.getMessageFull(ref, wanted.id).catch((error) => {
                if (isNotFound(error))
                    return null;
                throw error;
            }),
            collapsed.length === 0 ? [] : this.client.batchGetMetadata(ref, collapsed.map((row) => row.id), ['From', 'Date']),
        ]);
        const orphans = new Set();
        const summary = new Map();
        for (const item of summaries) {
            if (!('error' in item))
                summary.set(item.id, item.message);
            else if (isNotFound(item.error))
                orphans.add(item.id);
            else
                throw item.error;
        }
        if (fullOrMissing)
            return { open: wanted.id, full: fullOrMissing, summary, orphans };
        orphans.add(wanted.id);
        // Thư mở rộng mồ côi: thử lần lượt thư còn sống mới nhất (đã có ở batch), thư nào cũng 404 thì thư đó mồ côi nốt.
        for (const row of [...collapsed].reverse()) {
            if (orphans.has(row.id))
                continue;
            try {
                return { open: row.id, full: await this.client.getMessageFull(ref, row.id), summary, orphans };
            }
            catch (error) {
                if (!isNotFound(error))
                    throw error;
                orphans.add(row.id);
            }
        }
        return null;
    }
    // DSN-1/API-62: nội dung một thư thu gọn khi bấm mở.
    async body(session, messageId) {
        (0, mail_alias_1.requireAliasAddress)((await this.accounts.findById(session.accountId))?.address);
        const { rows } = await this.pool.query(`SELECT h.address AS hub
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
        WHERE s.alias_id = $1 AND s.gmail_message_id = $2 AND s.view <> 'purged'`, [session.accountId, messageId]);
        if (!rows[0])
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (!this.client)
            throw unavailable();
        try {
            const full = await this.client.getMessageFull({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: rows[0].hub }, messageId);
            return { id: messageId, ...(0, message_content_1.selectContent)(full), attachments: listAttachments(full.payload) };
        }
        catch (error) {
            exports.logger.warn({ err: error }, 'Tải nội dung thư từ Google thất bại');
            throw unavailable();
        }
    }
};
exports.ThreadDetailService = ThreadDetailService;
exports.ThreadDetailService = ThreadDetailService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository, Function, gmail_mail_client_1.GmailMailClient])
], ThreadDetailService);
