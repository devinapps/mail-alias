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
exports.AnnouncementSender = exports.ANNOUNCEMENT_NOT_FOUND = exports.ANNOUNCEMENT_IN_PROGRESS = void 0;
const common_1 = require("@nestjs/common");
const config_module_1 = require("../../common/config/config.module");
const error_codes_1 = require("../../common/errors/error-codes");
const encode_header_1 = require("../../common/mime/encode-header");
const logger_1 = require("../../common/logging/logger");
const db_module_1 = require("../../db/db.module");
const transaction_1 = require("../../db/transaction");
const gmail_mail_client_1 = require("../../google/gmail-mail.client");
const google_flow_1 = require("../../google/google-flow");
const linked_mailbox_checker_1 = require("./linked-mailbox.checker");
// SPEC-2/R-17, DSN-1/RZ-38, DSN-1/API-56 (confirm=true), DSN-1/API-57.
exports.ANNOUNCEMENT_IN_PROGRESS = 'ANNOUNCEMENT_IN_PROGRESS';
exports.ANNOUNCEMENT_NOT_FOUND = 'ANNOUNCEMENT_NOT_FOUND';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ERROR_TEXT = 500;
// Thư văn bản UTF-8, thân base64. SPEC-4/R-08: header qua mã hóa chung (common/mime): loại ký tự điều khiển, tiêu đề ngoài ASCII thành các encoded-word dưới 75 ký tự và được gấp dòng.
function buildMessage(from, to, subject, body) {
    const wrapped = (Buffer.from(body, 'utf8').toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');
    return [
        (0, encode_header_1.encodeAddressList)('From', [from]),
        (0, encode_header_1.encodeAddressList)('To', [to]),
        (0, encode_header_1.encodeTextHeader)('Subject', subject),
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapped,
        '',
    ].join('\r\n');
}
let AnnouncementSender = class AnnouncementSender {
    pool;
    checker;
    gmail;
    logger = (0, logger_1.createLogger)().child({ component: 'announcement-sender' });
    inflight = new Set();
    concurrency;
    constructor(pool, config, checker, gmail) {
        this.pool = pool;
        this.checker = checker;
        this.gmail = gmail;
        this.concurrency = config.google.announce_concurrency;
    }
    // Đợi các đợt đang gửi nền xong (tắt ứng dụng, test).
    async drain() {
        while (this.inflight.size > 0)
            await Promise.all([...this.inflight]);
    }
    async onApplicationShutdown() {
        await this.drain();
    }
    // API-56 confirm=true. Trả announcement_id ngay sau INSERT; việc gửi chạy tiếp nền, khóa tư vấn giữ suốt đợt (RZ-38).
    async start(adminId, subject, body, retryOf) {
        const admin = await this.pool.query('SELECT address FROM account WHERE id = $1', [adminId]);
        // SPEC-2/R-17: hộp thư liên kết kiểm trước khi INSERT announcement và trước khi gửi thư nào; không đạt thì ném 409 nêu lý do và cách sửa.
        const mailbox = await this.checker.assertSendable(admin.rows[0].address);
        const original = retryOf === undefined || retryOf === null ? null : await this.originalOf(retryOf);
        let resolveId;
        let rejectId;
        const started = new Promise((resolve, reject) => {
            resolveId = resolve;
            rejectId = reject;
        });
        const run = (0, transaction_1.withSessionAdvisoryLock)(this.pool, `announce:${adminId}`, async () => {
            const recipients = original === null ? await this.recipients() : await this.failedRecipients(original);
            const created = await this.pool.query('INSERT INTO announcement (admin_id, subject, body, recipient_count) VALUES ($1, $2, $3, $4) RETURNING id', [adminId, subject, body, recipients.length]);
            const id = created.rows[0].id;
            resolveId(id);
            await this.deliver(id, original, mailbox, subject, body, recipients);
            await this.summarize(id, mailbox, subject, recipients);
        }).then((result) => {
            if (!result.acquired)
                rejectId(new error_codes_1.AppError(exports.ANNOUNCEMENT_IN_PROGRESS, 409));
        });
        const tracked = run
            .catch((error) => {
            rejectId(error);
            this.logger.error({ err: error instanceof Error ? error.name : 'unknown' }, 'Announcement run failed');
        })
            .finally(() => this.inflight.delete(tracked));
        this.inflight.add(tracked);
        return started;
    }
    // API-57.
    async status(id) {
        if (!UUID.test(id))
            throw new error_codes_1.AppError(exports.ANNOUNCEMENT_NOT_FOUND, 404);
        const row = await this.pool.query('SELECT recipient_count, sent_count FROM announcement WHERE id = $1', [id]);
        if (row.rows.length === 0)
            throw new error_codes_1.AppError(exports.ANNOUNCEMENT_NOT_FOUND, 404);
        const failures = await this.pool.query('SELECT f.account_id, a.address, f.error_text FROM announcement_failure f JOIN account a ON a.id = f.account_id WHERE f.announcement_id = $1 ORDER BY lower(a.address)', [id]);
        return { recipient_count: row.rows[0].recipient_count, sent_count: row.rows[0].sent_count, failures: failures.rows };
    }
    // DSN-1/RZ-38: người nhận = DISTINCT lower(address) WHERE state = 'enabled' AND role = 'alias'.
    async recipients() {
        const { rows } = await this.pool.query("SELECT DISTINCT ON (lower(address)) id, address FROM account WHERE state = 'enabled' AND role = 'alias' ORDER BY lower(address), id");
        return rows;
    }
    async originalOf(retryOf) {
        if (typeof retryOf !== 'string' || !UUID.test(retryOf))
            throw new error_codes_1.AppError(exports.ANNOUNCEMENT_NOT_FOUND, 404);
        const { rows } = await this.pool.query('SELECT 1 FROM announcement WHERE id = $1', [retryOf]);
        if (rows.length === 0)
            throw new error_codes_1.AppError(exports.ANNOUNCEMENT_NOT_FOUND, 404);
        return retryOf;
    }
    // retry_of chỉ lấy announcement_failure của đợt gốc; alias không còn enabled thì bỏ qua.
    async failedRecipients(original) {
        const { rows } = await this.pool.query("SELECT a.id, a.address FROM announcement_failure f JOIN account a ON a.id = f.account_id WHERE f.announcement_id = $1 AND a.state = 'enabled' AND a.role = 'alias' ORDER BY lower(a.address)", [original]);
        return rows;
    }
    // Tối đa ANNOUNCE_CONCURRENCY thư cùng lúc; lỗi một người nhận ghi announcement_failure và vòng đi tiếp.
    async deliver(id, original, mailbox, subject, body, recipients) {
        const ref = { flow: google_flow_1.GOOGLE_FLOW.linked_mailbox, mailbox };
        let next = 0;
        const worker = async () => {
            while (next < recipients.length) {
                const recipient = recipients[next++];
                try {
                    await this.gmail.sendMessage(ref, buildMessage(mailbox, recipient.address, subject, body));
                }
                catch (error) {
                    const text = (error instanceof Error ? error.message : 'send failed').slice(0, MAX_ERROR_TEXT);
                    await this.pool.query('INSERT INTO announcement_failure (announcement_id, account_id, error_text) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [id, recipient.id, text]);
                    continue;
                }
                // Gửi lại thành công thì xóa dòng lỗi của đợt gốc trong cùng giao dịch với việc đếm: bấm gửi lại lần nữa không gửi trùng.
                await (0, transaction_1.withTransaction)(this.pool, async (tx) => {
                    await tx.query('UPDATE announcement SET sent_count = sent_count + 1 WHERE id = $1', [id]);
                    if (original !== null)
                        await tx.query('DELETE FROM announcement_failure WHERE announcement_id = $1 AND account_id = $2', [original, recipient.id]);
                });
            }
        };
        await Promise.all(Array.from({ length: Math.min(this.concurrency, recipients.length) }, worker));
    }
    // Thư tóm tắt tới hộp thư liên kết; lỗi gửi tóm tắt chỉ ghi log (không có tiêu đề hay địa chỉ trong log).
    async summarize(id, mailbox, subject, recipients) {
        const { rows } = await this.pool.query('SELECT sent_count FROM announcement WHERE id = $1', [id]);
        const failed = await this.status(id);
        const lines = [`Tổng: ${recipients.length}`, `Đã gửi: ${rows[0].sent_count}`, `Lỗi: ${failed.failures.length}`, ...failed.failures.map((f) => `${f.address}: ${f.error_text}`)];
        try {
            await this.gmail.sendMessage({ flow: google_flow_1.GOOGLE_FLOW.linked_mailbox, mailbox }, buildMessage(mailbox, mailbox, `Tóm tắt thông báo: ${subject}`, lines.join('\n')));
        }
        catch {
            this.logger.error('Announcement summary mail failed');
        }
    }
};
exports.AnnouncementSender = AnnouncementSender;
exports.AnnouncementSender = AnnouncementSender = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(db_module_1.PG_POOL)),
    __param(1, (0, common_1.Inject)(config_module_1.CONFIG)),
    __param(2, (0, common_1.Inject)(linked_mailbox_checker_1.LinkedMailboxChecker)),
    __param(3, (0, common_1.Inject)(gmail_mail_client_1.GmailMailClient)),
    __metadata("design:paramtypes", [Function, Object, Object, Object])
], AnnouncementSender);
