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
exports.AttachmentLinkService = exports.LINK_SIGNING_KEY = void 0;
exports.findAttachment = findAttachment;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../common/errors/error-codes");
const alias_isolation_guard_1 = require("../common/guards/alias-isolation.guard");
const logger_1 = require("../common/logging/logger");
const db_module_1 = require("../db/db.module");
const gmail_mail_client_1 = require("../google/gmail-mail.client");
const google_flow_1 = require("../google/google-flow");
const signed_link_1 = require("../temp-files/signed-link");
const message_content_1 = require("./message-content");
const logger = (0, logger_1.createLogger)().child({ component: 'mail' });
// Khóa ký HMAC của link tải (DSN-1/RZ-64); giá trị thật là tham số SSM mail.signing_key_param, nối ở MailModule.register (cùng chỗ UNDO_SIGNING_KEY).
exports.LINK_SIGNING_KEY = Symbol('LINK_SIGNING_KEY');
// Mã 410 không có trong ErrorCode chung nên dùng mã riêng (như Undo của thread-actions.service).
const gone = () => new error_codes_1.AppError('GONE', 410);
const unavailable = () => new error_codes_1.AppError(error_codes_1.ErrorCode.SERVICE_UNAVAILABLE, 503);
const isNotFound = (error) => error instanceof gmail_mail_client_1.GmailApiError && error.status === 404;
// SPEC-3/R-20, DSN-1/DM-34: tìm part đính kèm theo partId (duyệt đệ quy mọi độ sâu; thiếu partId thì dùng đường dẫn chỉ số, như listAttachments).
// Part nội dung hay multipart không phải đính kèm nên không bao giờ khớp.
function findAttachment(payload, partId, path = '') {
    if (!payload)
        return undefined;
    if ((0, message_content_1.isAttachment)(payload) && (payload.partId ?? path) === partId)
        return payload;
    for (const [index, part] of (payload.parts ?? []).entries()) {
        const found = findAttachment(part, partId, path === '' ? `${index}` : `${path}.${index}`);
        if (found)
            return found;
    }
    return undefined;
}
// DSN-1/CMP-06, API-78, API-79. Quyền sở hữu thư đã được AliasIsolationGuard tra trước handler của API-78; dịch vụ vẫn tra lại theo alias của phiên ở cả hai
// đường nên link của alias khác hay thư đã purged không bao giờ ra byte (SPEC-3/R-20).
let AttachmentLinkService = class AttachmentLinkService {
    pool;
    signingKey;
    client;
    // Client Gmail do GoogleModule cung cấp: chưa có thì trả 503.
    constructor(pool, signingKey, client) {
        this.pool = pool;
        this.signingKey = signingKey;
        this.client = client;
    }
    // API-78: đường dẫn ký sống 5 phút (hạn = tạo + 300 giây, SPEC-3/R-20). Part không có hoặc không phải đính kèm: 404; Gmail lỗi: 503.
    async createLink(session, messageId, attachmentId) {
        if (!(await this.part(session.accountId, messageId, attachmentId)))
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        const token = (0, signed_link_1.signAttachmentLink)(this.signingKey, { aliasId: session.accountId, messageId, partId: attachmentId, exp: Date.now() + signed_link_1.LINK_TTL_MS });
        return { url: `/api/files/${token}` };
    }
    // API-79: chữ ký sai hay alias khác là 404 (kiểm trước hạn, như Undo); đúng alias mà quá hạn là 410.
    async download(session, token) {
        const verdict = (0, signed_link_1.verifyAttachmentLink)(this.signingKey, token, Date.now());
        if (verdict.kind === 'invalid' || verdict.claims.aliasId !== session.accountId)
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (verdict.kind === 'expired')
            throw gone();
        const { messageId, partId } = verdict.claims;
        const found = await this.part(session.accountId, messageId, partId);
        if (!found)
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        try {
            // Đính kèm nhỏ có thể nằm ngay trong body.data; còn lại lấy qua attachmentId. Toàn bộ tệp ở trong bộ nhớ (trần 25 MB).
            const { part, hub } = found;
            const attachmentId = part.body?.attachmentId;
            const bytes = attachmentId !== undefined && attachmentId !== ''
                ? await this.client.getAttachment({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: hub }, messageId, attachmentId)
                : Buffer.from(part.body?.data ?? '', 'base64url');
            return { name: part.filename ?? '', bytes };
        }
        catch (error) {
            if (isNotFound(error))
                throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
            logger.warn({ err: error }, 'Tải đính kèm từ Google thất bại');
            throw unavailable();
        }
    }
    async part(aliasId, messageId, partId) {
        const { rows } = await this.pool.query(`SELECT h.address AS hub
         FROM alias_message_state s
         JOIN account a ON a.id = s.alias_id
         JOIN hub h ON h.id = a.hub_id
        WHERE s.alias_id = $1 AND s.gmail_message_id = $2 AND s.view <> 'purged'`, [aliasId, messageId]);
        if (!rows[0])
            throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
        if (!this.client)
            throw unavailable();
        try {
            const full = await this.client.getMessageFull({ flow: google_flow_1.GOOGLE_FLOW.hub, mailbox: rows[0].hub }, messageId);
            const part = findAttachment(full.payload, partId);
            return part ? { part, hub: rows[0].hub } : undefined;
        }
        catch (error) {
            if (isNotFound(error))
                throw (0, alias_isolation_guard_1.aliasObjectNotFound)();
            logger.warn({ err: error }, 'Tải cấu trúc thư từ Google thất bại');
            throw unavailable();
        }
    }
};
exports.AttachmentLinkService = AttachmentLinkService;
exports.AttachmentLinkService = AttachmentLinkService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(exports.LINK_SIGNING_KEY)),
    __param(2, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [Function, String, gmail_mail_client_1.GmailMailClient])
], AttachmentLinkService);
