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
exports.ComposePrefillService = exports.forwardSubject = exports.replySubject = exports.COMPOSE_MODES = void 0;
exports.replyRecipients = replyRecipients;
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
const thread_detail_service_1 = require("./thread-detail.service");
const logger = (0, logger_1.createLogger)().child({ component: 'mail' });
exports.COMPOSE_MODES = ['reply', 'replyAll', 'forward'];
// SPEC-3/R-13, DSN-1/RZ-57: "đã có tiền tố trả lời" là "Re:" không phân biệt chữ hoa, có hoặc không có dấu cách; "Aw:", "TL:" không tính.
const REPLY_PREFIX = /^re:\s?/i;
const FORWARD_PREFIX = /^fwd:/i;
const replySubject = (subject) => (REPLY_PREFIX.test(subject) ? subject : `Re: ${subject}`);
exports.replySubject = replySubject;
// SPEC-3/R-15: không thêm "Fwd:" khi tiêu đề đã bắt đầu bằng "Fwd:".
const forwardSubject = (subject) => (FORWARD_PREFIX.test(subject) ? subject : `Fwd: ${subject}`);
exports.forwardSubject = forwardSubject;
// Mỗi địa chỉ một lần theo sameAddress (SPEC-3/R-02), bỏ chính alias (SPEC-3/R-13: người nhận không bao giờ là alias).
function recipients(candidates, alias) {
    const result = [];
    for (const address of candidates) {
        if (address === '' || (0, address_1.sameAddress)(address, alias) || result.some((existing) => (0, address_1.sameAddress)(existing, address)))
            continue;
        result.push(address);
    }
    return result;
}
// Bảng quyết định SPEC-3/R-13: thư alias đã gửi thì To và Cc của thư đó; ngược lại Reply-To nếu có, còn lại người gửi. Reply all (SPEC-3/R-14) gộp thêm
// To và Cc của thư gốc (TK-36). Bản Reply là một danh sách người nhận duy nhất nên đặt hết ở `to`.
function replyRecipients(headers, alias, all = false) {
    if (headers.sentByAlias)
        return { to: recipients([...headers.to, ...headers.cc], alias), cc: [] };
    const sender = headers.replyTo.length > 0 ? headers.replyTo : headers.from;
    if (!all)
        return { to: recipients(sender, alias), cc: [] };
    // SPEC-3/R-14, AC-27, AC-98: To = người gửi (hoặc Reply-To) rồi To của thư gốc; Cc = Cc của thư gốc chưa có trong To.
    const to = recipients([...sender, ...headers.to], alias);
    return { to, cc: recipients(headers.cc, alias).filter((address) => !to.some((existing) => (0, address_1.sameAddress)(existing, address))) };
}
const header = (message, name) => message.payload?.headers?.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())?.value ?? '';
// DSN-1/API-77, RZ-57. Quyền sở hữu của id đã được AliasIsolationGuard tra trước handler (DSN-1/RZ-48).
let ComposePrefillService = class ComposePrefillService {
    accounts;
    pool;
    client;
    constructor(accounts, pool, client) {
        this.accounts = accounts;
        this.pool = pool;
        this.client = client;
    }
    async prefill(session, messageId, mode) {
        // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi truy vấn và lời gọi Google.
        const alias = (0, mail_alias_1.requireAliasAddress)((await this.accounts.findById(session.accountId))?.address);
        const { rows } = await this.pool.query(`SELECT h.address AS hub, s.sent_by_alias
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
        WHERE s.alias_id = $1 AND s.gmail_message_id = $2 AND s.view <> 'purged'`, [session.accountId, messageId]);
        const row = rows[0];
        if (!row)
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (!this.client)
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
        let message;
        try {
            message = await this.client.getMessageFull({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: row.hub }, messageId);
        }
        catch (error) {
            logger.warn({ err: error }, 'Tải thư để soạn trả lời từ Google thất bại');
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
        }
        const list = (name) => (0, address_1.parseAddressList)(header(message, name));
        const subject = header(message, 'Subject');
        const target = mode === 'forward'
            ? { to: [], cc: [] }
            : replyRecipients({ from: list('From'), replyTo: list('Reply-To'), to: list('To'), cc: list('Cc'), sentByAlias: row.sent_by_alias }, alias, mode === 'replyAll');
        return {
            ...target,
            subject: mode === 'forward' ? (0, exports.forwardSubject)(subject) : (0, exports.replySubject)(subject),
            quote: { from: header(message, 'From'), to: list('To'), cc: list('Cc'), date: header(message, 'Date'), subject, ...(0, message_content_1.selectContent)(message) },
            attachments: mode === 'forward' ? (0, thread_detail_service_1.listAttachments)(message.payload) : [],
        };
    }
};
exports.ComposePrefillService = ComposePrefillService;
exports.ComposePrefillService = ComposePrefillService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository, Function, gmail_mail_client_1.GmailMailClient])
], ComposePrefillService);
