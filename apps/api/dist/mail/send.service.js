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
exports.SendService = void 0;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const account_repository_1 = require("../accounts/account.repository");
const error_codes_1 = require("../common/errors/error-codes");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const address_1 = require("../mail-index/address");
const header_validator_1 = require("./header-validator");
const mail_alias_1 = require("./mail-alias");
const mime_builder_1 = require("./mime-builder");
const message_ownership_repository_1 = require("./message-ownership.repository");
const send_ledger_repository_1 = require("./send-ledger.repository");
const staged_file_repository_1 = require("../temp-files/staged-file.repository");
const quota_service_1 = require("../temp-files/quota.service");
const temp_file_store_1 = require("../temp-files/temp-file-store");
const attachment_list_1 = require("./attachment-list");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
const logger = (0, logger_1.createLogger)().child({ component: 'mail' });
// Message-ID duy nhất cho bản soạn, miền lấy từ địa chỉ alias.
const newMessageId = (alias) => `<${(0, node_crypto_1.randomUUID)()}@${alias.slice(alias.lastIndexOf('@') + 1)}>`;
// DSN-1/API-76, CMP-06. Gửi thư đầu tiên của một bản soạn (TK-33 thêm idempotencyKey và dò Sent).
let SendService = class SendService {
    accounts;
    pool;
    client;
    // Chỉ dùng đọc và xóa theo disk_path đã lưu ở staged_file nên không cần thư mục tạm.
    store = new temp_file_store_1.TempFileStore('');
    // Đồng hồ cho hạn bản tạm (test thay được).
    now = () => new Date();
    constructor(accounts, pool, client) {
        this.accounts = accounts;
        this.pool = pool;
        this.client = client;
    }
    async send(session, input) {
        // SPEC-3/R-03: địa chỉ alias rỗng thì lỗi trước mọi lời gọi Google.
        const account = await this.accounts.findById(session.accountId);
        const alias = (0, mail_alias_1.requireAliasAddress)(account?.address);
        // DSN-1/API-76: đính kèm gốc chỉ đi với chuyển tiếp.
        if (input.forwardAttachmentIds !== undefined && input.reply?.mode !== 'forward')
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
        // SPEC-3/R-24, DSN-1/RZ-68: kiểm header trước mọi bước gửi.
        (0, header_validator_1.validateOutgoingHeaders)({ to: input.to, cc: input.cc ?? [], bcc: input.bcc ?? [], subject: input.subject });
        const { rows } = await this.pool.query('SELECT h.id AS hub_id, h.address AS hub FROM account a JOIN hub h ON h.id = a.hub_id WHERE a.id = $1', [session.accountId]);
        const hub = rows[0]?.hub;
        const client = this.client;
        // SPEC-3/R-04, AC-10: thư được trả lời phải thuộc alias (thư alias khác, đã purged, id lạ đều 404) trước mọi bước gửi.
        if (input.reply !== undefined && !(await this.ownsMessage(session.accountId, input.reply.messageId)))
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (!hub || !client)
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
        const ref = { flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub };
        // SPEC-3/R-21, DSN-1/RZ-54: khóa dòng sổ của bản soạn suốt lúc gửi; lần bấm đồng thời chờ rồi nhận kết quả cũ.
        // Giao dịch luôn COMMIT (kể cả khi gửi lỗi) để dòng `sending` và Message-ID còn lại cho lần Retry dò trong Sent.
        let consumed = [];
        const db = await this.pool.connect();
        try {
            await db.query('BEGIN');
            const row = await send_ledger_repository_1.SendLedgerRepository.claim(db, session.accountId, input.idempotencyKey, newMessageId(alias));
            if (row.state === 'sent')
                return { messageId: row.gmailMessageId };
            try {
                // SPEC-3/R-19, DSN-1/RZ-63: còn tệp đang tải hay không còn bản tạm thì 409, không gọi Google.
                const staged = await this.stagedFiles(db, session.accountId, input.uploadIds ?? []);
                // SPEC-3/R-15, R-19, R-04: đính kèm gốc theo partId; id lạ 404, tổng gốc cộng mới (theo size của Gmail) quá 25 MB thì 413 trước khi tải.
                const originals = await this.originalAttachments(client, ref, input, staged);
                // SPEC-3/R-11, DSN-1/RZ-55: alias chưa là send-as của hub thì 422 và không gọi send.
                const sendAs = await client.listSendAs(ref);
                if (!sendAs.some((entry) => (0, address_1.sameAddress)((0, address_1.normalizeAddress)(entry.sendAsEmail), alias)))
                    throw new error_codes_1.AppError(error_codes_1.ErrorCode.UNPROCESSABLE_ENTITY, 422);
                // SPEC-3/AC-70: lần trước có thể Google đã nhận mà phản hồi mất; thư mang Message-ID của bản soạn đã có trong Sent thì coi là đã gửi.
                const existing = await client.findSentByMessageId(ref, row.rfc822MessageId);
                let messageId = existing[0]?.id;
                if (messageId === undefined) {
                    // SPEC-3/R-13, DSN-1/RZ-57: trả lời mang threadId, In-Reply-To và References (chuỗi trước cộng thư được trả lời) của thư gốc.
                    // Chuyển tiếp là thư mới tới người khác nên không đặt threadId, In-Reply-To, References.
                    const threading = input.reply === undefined || input.reply.mode === 'forward' ? undefined : await this.replyThreading(client, ref, input.reply.messageId);
                    const forwarded = await Promise.all(originals.map(async (file) => ({ filename: file.name, content: await this.originalBytes(client, ref, input.reply.messageId, file.part) })));
                    const attachments = [...forwarded, ...(await Promise.all(staged.map(async (file) => ({ filename: file.original_name, content: await this.store.read(file.disk_path) }))))];
                    const raw = (0, mime_builder_1.buildMimeMessage)({
                        from: { displayName: account?.displayName ?? '', address: alias },
                        to: input.to,
                        ...(input.cc === undefined ? {} : { cc: input.cc }),
                        ...(input.bcc === undefined ? {} : { bcc: input.bcc }),
                        subject: input.subject,
                        text: input.bodyText,
                        ...(attachments.length === 0 ? {} : { attachments }),
                        ...(threading === undefined ? {} : { inReplyTo: threading.inReplyTo, references: threading.references }),
                    });
                    // buildMimeMessage không phát Message-ID: thêm đầu thư để dò được trong Sent.
                    messageId = (await client.sendMessage(ref, `Message-ID: ${row.rfc822MessageId}\r\n${raw}`, threading === undefined ? {} : { threadId: threading.threadId })).id;
                }
                // SPEC-3/R-12, DSN-1/RZ-56: cùng giao dịch với markSent, ghi sở hữu cho alias cùng hub trong To, Cc, Bcc.
                await message_ownership_repository_1.MessageOwnershipRepository.recordSameHubSend(db, rows[0].hub_id, messageId, [...input.to, ...(input.cc ?? []), ...(input.bcc ?? [])]);
                await send_ledger_repository_1.SendLedgerRepository.markSent(db, session.accountId, input.idempotencyKey, messageId);
                // SPEC-3/R-20, DSN-1/RZ-64: bản tạm bị xóa ngay sau gửi thành công (dòng cùng giao dịch, byte trên đĩa sau COMMIT).
                if (staged.length > 0)
                    await db.query('DELETE FROM staged_file WHERE alias_id = $1 AND id = ANY($2::uuid[])', [session.accountId, staged.map((file) => file.id)]);
                consumed = staged.map((file) => file.disk_path);
                return { messageId };
            }
            catch (error) {
                if (error instanceof error_codes_1.AppError)
                    throw error;
                logger.warn({ err: error }, 'Gửi thư qua Google thất bại');
                throw new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
            }
        }
        finally {
            try {
                await db.query('COMMIT');
                await Promise.all(consumed.map((path) => this.store.remove(path)));
            }
            finally {
                db.release();
            }
        }
    }
    // Bản tạm của alias theo uploadIds, giữ đúng thứ tự. Mỗi tệp phải tải đủ byte; id lạ hay của alias khác coi như không có (SPEC-3/R-04).
    async stagedFiles(db, aliasId, uploadIds) {
        const ids = [...new Set(uploadIds)];
        if (ids.length === 0)
            return [];
        // SPEC-3/R-20, DSN-1/RZ-64: lần gửi là một lần dùng; bản quá 59 phút không dùng coi như không còn (409, alias tải lại).
        const usable = await staged_file_repository_1.StagedFileRepository.touchUsable(db, aliasId, ids, this.now());
        const { rows } = await db.query('SELECT id, original_name, size, bytes_received, disk_path FROM staged_file WHERE alias_id = $1 AND id = ANY($2::uuid[])', [aliasId, usable]);
        const byId = new Map(rows.map((row) => [row.id, row]));
        const ordered = ids.map((id) => byId.get(id));
        if (ordered.some((row) => row === undefined || Number(row.bytes_received) < Number(row.size)))
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.CONFLICT, 409, { reason: 'ATTACHMENTS_UPLOADING' });
        return ordered;
    }
    // Đính kèm gốc được chọn, theo thứ tự forwardAttachmentIds, loại trùng. Không có gì thì không gọi Google.
    async originalAttachments(client, ref, input, staged) {
        const ids = [...new Set(input.forwardAttachmentIds ?? [])];
        if (ids.length === 0)
            return [];
        const message = await client.getMessageFull(ref, input.reply.messageId);
        const originals = ids.map((id) => {
            const part = (0, attachment_list_1.findAttachment)(message.payload, id);
            if (!part)
                throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
            return { part, name: part.filename ?? '', size: part.body?.size ?? 0 };
        });
        const total = originals.reduce((sum, file) => sum + file.size, 0) + staged.reduce((sum, file) => sum + Number(file.size), 0);
        if (total > temp_file_store_1.MAX_UPLOAD_BYTES)
            throw new error_codes_1.AppError(error_codes_1.ErrorCode.PAYLOAD_TOO_LARGE, 413, { reason: quota_service_1.QuotaReason.MESSAGE_TOTAL });
        return originals;
    }
    // Byte của đính kèm gốc: lấy thẳng từ Gmail (không qua staged_file); đính kèm nhỏ nằm ngay trong body.data.
    async originalBytes(client, ref, messageId, part) {
        const attachmentId = part.body?.attachmentId;
        return attachmentId !== undefined && attachmentId !== '' ? client.getAttachment(ref, messageId, attachmentId) : Buffer.from(part.body?.data ?? '', 'base64url');
    }
    async ownsMessage(aliasId, messageId) {
        if (!mail_ownership_lookup_1.ID_FORMAT.test(messageId))
            return false;
        const { rowCount } = await this.pool.query("SELECT 1 FROM alias_message_state WHERE alias_id = $1 AND gmail_message_id = $2 AND view <> 'purged'", [aliasId, messageId]);
        return rowCount !== null && rowCount > 0;
    }
    async replyThreading(client, ref, messageId) {
        const message = await client.getMessageFull(ref, messageId);
        const header = (name) => message.payload?.headers?.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())?.value ?? '';
        const own = header('Message-ID').trim();
        const chain = header('References').split(/\s+/).filter((id) => id !== '');
        return { threadId: message.threadId, inReplyTo: own, references: own === '' || chain.includes(own) ? chain : [...chain, own] };
    }
};
exports.SendService = SendService;
exports.SendService = SendService = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [account_repository_1.AccountRepository, Function, gmail_mail_client_1.GmailMailClient])
], SendService);
