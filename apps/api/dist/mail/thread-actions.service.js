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
exports.ThreadActionsService = exports.UNDO_SIGNING_KEY = void 0;
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const error_codes_1 = require("../common/errors/error-codes");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const transaction_1 = require("../db/transaction");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const mail_alias_1 = require("./mail-alias");
const thread_list_repository_1 = require("./thread-list.repository");
const thread_state_machine_1 = require("./thread-state.machine");
const trash_labels_1 = require("./trash-labels");
const undo_token_1 = require("./undo-token");
const logger = (0, logger_1.createLogger)().child({ component: 'mail' });
// Khóa ký HMAC của Undo token (DSN-1/RZ-61); giá trị là tham số SSM mail.signing_key_param, nối ở MailModule.register.
exports.UNDO_SIGNING_KEY = Symbol('UNDO_SIGNING_KEY');
// Mã 410 không có trong ErrorCode chung nên dùng mã riêng; bộ lọc lỗi đưa `code` của AppError vào thân.
const gone = () => new error_codes_1.AppError('GONE', 410);
const conflict = () => new error_codes_1.AppError(error_codes_1.ErrorCode.CONFLICT, 409);
const unavailable = () => new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
// DSN-1/CMP-06, API-65, API-66, API-67, RZ-61. Quyền sở hữu hội thoại đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48); mọi câu SQL vẫn khóa
// theo alias của phiên nên không đường nào đổi thư của alias khác (SPEC-3/R-17). Label Gmail SPAM/TRASH đổi trong cùng giao dịch qua client Gmail (PLAN-4/TK-26, SPEC-3/R-17); chưa có client (chưa nối Google vào ứng dụng) thì bỏ qua bước label.
let ThreadActionsService = class ThreadActionsService {
    accounts;
    pool;
    signingKey;
    client;
    constructor(accounts, pool, signingKey, client) {
        this.accounts = accounts;
        this.pool = pool;
        this.signingKey = signingKey;
        this.client = client;
    }
    // SPEC-3/R-17: xóa chỉ áp thư của alias ở view hiện tại (Inbox: thư nhận; Sent: thư gửi; Spam: thư spam) trong một giao dịch, cả hội thoại cùng lúc (SPEC-3/AC-87, AC-131).
    // Trash và Imported không xóa được (SPEC-3/R-26): 409. Không có thư nào để xóa ở view đó cũng 409.
    async trash(session, threadId, view) {
        await this.requireAlias(session);
        if (view === 'trash' || view === 'imported')
            throw conflict();
        const now = new Date();
        await this.run(async (tx) => {
            await (0, trash_labels_1.lockThread)(tx, session.accountId, threadId);
            const ids = await this.lockedIds(tx, session.accountId, threadId, thread_list_repository_1.VIEW_FILTER[view]);
            const moved = (await (0, thread_state_machine_1.applyTransitions)(tx, session.accountId, ids, 'delete', now)).flatMap((applied) => (applied.result.kind === 'moved' ? [{ messageId: applied.messageId, fromSpam: applied.result.to.viewBeforeTrash === 'spam' }] : []));
            if (moved.length === 0)
                throw conflict();
            await this.syncLabels(tx, session.accountId, 'delete', moved);
        });
        return { undoToken: (0, undo_token_1.signUndoToken)(this.signingKey, { aliasId: session.accountId, threadId, at: now.getTime() }) };
    }
    // SPEC-3/R-17, X-02, X-08: Restore đưa mọi thư của alias đang ở Trash trong hội thoại về view gốc; không có thư ở Trash: 409.
    async restore(session, threadId) {
        await this.requireAlias(session);
        await this.run(async (tx) => {
            await (0, trash_labels_1.lockThread)(tx, session.accountId, threadId);
            const ids = await this.lockedIds(tx, session.accountId, threadId, thread_list_repository_1.VIEW_FILTER.trash);
            if (ids.length === 0)
                throw conflict();
            await this.restoreIds(tx, session.accountId, ids);
        });
    }
    // SPEC-3/R-17, DSN-1/API-67: token sai chữ ký hay của alias khác là 404 như id lạ; quá 10 giây (tính ở server) là 410.
    // Chỉ đưa lại các thư vào Trash đúng lúc của token; đã Restore trước đó thì không còn thư nào: 404.
    async undo(session, token) {
        await this.requireAlias(session);
        const verdict = (0, undo_token_1.verifyUndoToken)(this.signingKey, token, Date.now());
        if (verdict.kind === 'invalid' || verdict.payload.aliasId !== session.accountId)
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (verdict.kind === 'expired')
            throw gone();
        const { threadId, at } = verdict.payload;
        await this.run(async (tx) => {
            await (0, trash_labels_1.lockThread)(tx, session.accountId, threadId);
            const ids = await this.lockedIds(tx, session.accountId, threadId, `${thread_list_repository_1.VIEW_FILTER.trash} AND s.entered_view_at = $3`, [new Date(at)]);
            if (ids.length === 0)
                throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
            await this.restoreIds(tx, session.accountId, ids);
        });
    }
    // SPEC-3/R-18, X-04: Not spam đưa mọi thư của alias đang ở Spam trong hội thoại về Inbox (view active) và gỡ label SPAM chung; thư view khác giữ nguyên,
    // Spam của alias khác cùng hub không đổi (SPEC-3/AC-13). Không có thư ở Spam: 409.
    async notSpam(session, threadId) {
        await this.requireAlias(session);
        await this.run(async (tx) => {
            await (0, trash_labels_1.lockThread)(tx, session.accountId, threadId);
            const ids = await this.lockedIds(tx, session.accountId, threadId, thread_list_repository_1.VIEW_FILTER.spam);
            if (ids.length === 0)
                throw conflict();
            const moved = (await (0, thread_state_machine_1.applyTransitions)(tx, session.accountId, ids, 'notSpam', new Date())).flatMap((applied) => (applied.result.kind === 'moved' ? [applied.messageId] : []));
            await this.removeSpamLabel(tx, session.accountId, moved);
        });
    }
    // SPEC-3/R-26, X-10: chuyển mọi thư của alias đang ở Imported trong hội thoại về Inbox; không có thư ở Imported: 409. Thư nhập đã bị gỡ SPAM và TRASH nên không đổi label.
    async moveToInbox(session, threadId) {
        await this.requireAlias(session);
        await this.run(async (tx) => {
            await (0, trash_labels_1.lockThread)(tx, session.accountId, threadId);
            const ids = await this.lockedIds(tx, session.accountId, threadId, thread_list_repository_1.VIEW_FILTER.imported);
            if (ids.length === 0)
                throw conflict();
            await (0, thread_state_machine_1.applyTransitions)(tx, session.accountId, ids, 'moveToInbox', new Date());
        });
    }
    // Gmail lỗi ném ra: giao dịch rollback và trả 503 (cùng cách với TRASH, PLAN-4/TK-26).
    async removeSpamLabel(tx, aliasId, messageIds) {
        if (!this.client || messageIds.length === 0)
            return;
        const { rows } = await tx.query('SELECT h.address FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [aliasId]);
        const hub = rows[0]?.address;
        if (!hub)
            return;
        for (const messageId of messageIds)
            await this.client.modifyMessage({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub }, messageId, { addLabelIds: [], removeLabelIds: ['SPAM'] });
    }
    // Restore và Undo: đưa thư về view gốc rồi gỡ TRASH chung (SPEC-3/R-17).
    async restoreIds(tx, aliasId, ids) {
        const moved = (await (0, thread_state_machine_1.applyTransitions)(tx, aliasId, ids, 'restore', new Date())).flatMap((applied) => (applied.result.kind === 'moved' ? [{ messageId: applied.messageId, fromSpam: false }] : []));
        await this.syncLabels(tx, aliasId, 'restore', moved);
    }
    // Lỗi Gmail ném ra: giao dịch rollback và dịch vụ trả 503, trạng thái trong app không đổi.
    async syncLabels(tx, aliasId, event, moved) {
        if (this.client)
            await (0, trash_labels_1.syncTrashLabels)(tx, this.client, aliasId, event, moved);
    }
    async requireAlias(session) {
        // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn.
        (0, mail_alias_1.requireAliasAddress)((await this.accounts.findById(session.accountId))?.address);
    }
    // Lỗi DB là 503 và giao dịch rollback nên trạng thái không đổi; AppError nghiệp vụ đi qua nguyên vẹn.
    async run(work) {
        try {
            await (0, transaction_1.withTransaction)(this.pool, work);
        }
        catch (error) {
            if (error instanceof error_codes_1.AppError)
                throw error;
            logger.warn({ err: error }, 'Đổi view của hội thoại thất bại');
            throw unavailable();
        }
    }
    // Khóa dòng trạng thái của alias cho các thư của hội thoại thỏa `filter` (alias là $1, hội thoại là $2, tham số thêm từ $3).
    async lockedIds(tx, aliasId, threadId, filter, extra = []) {
        const { rows } = await (0, transaction_1.selectForUpdate)(tx, `SELECT s.gmail_message_id AS id
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN message_index m ON m.hub_id = a.hub_id AND m.id = s.gmail_message_id
        WHERE s.alias_id = $1 AND m.thread_id = $2 AND ${filter}
        ORDER BY s.gmail_message_id`, [aliasId, threadId, ...extra]);
        return rows.map((row) => row.id);
    }
};
exports.ThreadActionsService = ThreadActionsService;
exports.ThreadActionsService = ThreadActionsService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(2, (0, common_1.Inject)(exports.UNDO_SIGNING_KEY)),
    __param(3, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository, Function, String, gmail_mail_client_1.GmailMailClient])
], ThreadActionsService);
