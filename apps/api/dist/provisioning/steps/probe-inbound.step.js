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
exports.ProbeInboundStep = exports.PROBE_INBOUND_STEP_NAME = exports.bareMessageId = exports.PROBE_MAILBOX = void 0;
exports.buildProbeMail = buildProbeMail;
const node_crypto_1 = require("node:crypto");
const common_1 = require("@nestjs/common");
const gmail_mail_client_1 = require("../../google/gmail-mail.client");
const google_flow_1 = require("../../google/google-flow");
const read_back_1 = require("../../google/read-back");
const step_executor_1 = require("../step-executor");
// Hộp thư kiểm tra (SPEC-2/R-07) đặt trong cấu hình môi trường; do module chủ cấp qua DI.
exports.PROBE_MAILBOX = Symbol('PROBE_MAILBOX');
// Thư thử RFC 5322 tối giản; Message-ID riêng mỗi lần gửi để khớp thư đã nhận. Phần miền của Message-ID lấy từ `domainOf`.
function buildProbeMail(input) {
    const messageId = `<probe-${(0, node_crypto_1.randomUUID)()}@${input.domainOf.slice(input.domainOf.lastIndexOf('@') + 1)}>`;
    const lines = [
        `From: ${input.from}`,
        `To: ${input.to}`,
        `Subject: ${input.subject}`,
        `Message-ID: ${messageId}`,
        'Content-Type: text/plain; charset=UTF-8',
    ];
    return { raw: `${lines.join('\r\n')}\r\n\r\nThu thu kiem tra ready`, messageId };
}
const bareMessageId = (messageId) => messageId.replace(/^<(.*)>$/s, '$1');
exports.bareMessageId = bareMessageId;
exports.PROBE_INBOUND_STEP_NAME = 'probe_inbound';
// SPEC-2/R-07, DSN-1/RZ-28 bước `probe_inbound`: hộp thư kiểm tra gửi một thư tới alias, rồi đọc trên hộp thư hub (mạo danh hub) tới khi thấy
// thư trong INBOX với đúng Message-ID, trong 10 phút tính từ lần gọi đầu của bước (SPEC-2/R-06).
let ProbeInboundStep = class ProbeInboundStep {
    gmail;
    probeMailbox;
    name = exports.PROBE_INBOUND_STEP_NAME;
    constructor(gmail, probeMailbox) {
        this.gmail = gmail;
        this.probeMailbox = probeMailbox;
    }
    async run(ctx) {
        const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
        const hubRef = { flow: ctx.flow, mailbox: ctx.hubAddress };
        const mail = buildProbeMail({ from: this.probeMailbox, to: ctx.address, subject: 'Kiem tra thu den', domainOf: this.probeMailbox });
        try {
            await (0, read_back_1.confirmWithReadBack)({
                name: this.name,
                write: () => this.gmail.sendMessage({ flow: google_flow_1.GOOGLE_FLOW.probe, mailbox: this.probeMailbox }, mail.raw),
                read: async () => {
                    const page = await this.gmail.listMessages(hubRef, { labelIds: ['INBOX'], q: `rfc822msgid:${(0, exports.bareMessageId)(mail.messageId)}` });
                    for (const ref of page.messages) {
                        const found = await this.gmail.getMessageMetadata(hubRef, ref.id, ['Message-ID']);
                        const header = found.payload?.headers?.find((item) => item.name.toLowerCase() === 'message-id')?.value;
                        if (header !== undefined && (0, exports.bareMessageId)(header.trim()) === (0, exports.bareMessageId)(mail.messageId))
                            return true;
                    }
                    return false;
                },
            }, firstCallAt, { clock: ctx.clock });
            return { step: this.name, status: 'done', firstCallAt };
        }
        catch (error) {
            return { step: this.name, status: 'failed', firstCallAt, failure: (0, step_executor_1.toStepFailure)(this.name, error) };
        }
    }
};
exports.ProbeInboundStep = ProbeInboundStep;
exports.ProbeInboundStep = ProbeInboundStep = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(gmail_mail_client_1.GmailMailClient)),
    __param(1, (0, common_1.Inject)(exports.PROBE_MAILBOX)),
    __metadata("design:paramtypes", [Object, String])
], ProbeInboundStep);
