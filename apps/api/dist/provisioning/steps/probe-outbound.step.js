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
exports.ProbeOutboundStep = exports.PROBE_OUTBOUND_STEP_NAME = void 0;
const common_1 = require("@nestjs/common");
const gmail_mail_client_1 = require("../../google/gmail-mail.client");
const google_flow_1 = require("../../google/google-flow");
const read_back_1 = require("../../google/read-back");
const step_executor_1 = require("../step-executor");
const probe_inbound_step_1 = require("./probe-inbound.step");
exports.PROBE_OUTBOUND_STEP_NAME = 'probe_outbound';
// Thư thử tới hộp thư kiểm tra nhưng From không phải alias (Gmail đã đổi thành địa chỉ hub vì chưa có send-as): lỗi dứt khoát, không đọc lại thêm.
class ProbeFromMismatchError extends Error {
    constructor(step) {
        super(`Bước "${step}": thư thử tới hộp thư kiểm tra nhưng From không phải địa chỉ alias`);
        this.name = 'ProbeFromMismatchError';
    }
}
// "Tên <địa chỉ>" hoặc địa chỉ trần, hạ chữ thường.
const addressOf = (from) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();
// SPEC-2/R-07, DSN-1/RZ-28 bước `probe_outbound`: hub gửi một thư với From là alias tới hộp thư kiểm tra; đọc ở hộp thư kiểm tra (mạo danh theo
// luồng probe, SPEC-2/R-15) với đúng Message-ID rồi kiểm From là alias, không phải hub; mỗi bước chịu 10 phút (SPEC-2/R-06).
let ProbeOutboundStep = class ProbeOutboundStep {
    gmail;
    probeMailbox;
    name = exports.PROBE_OUTBOUND_STEP_NAME;
    constructor(gmail, probeMailbox) {
        this.gmail = gmail;
        this.probeMailbox = probeMailbox;
    }
    async run(ctx) {
        const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
        const probeRef = { flow: google_flow_1.GOOGLE_FLOW.probe, mailbox: this.probeMailbox };
        const mail = (0, probe_inbound_step_1.buildProbeMail)({ from: ctx.address, to: this.probeMailbox, subject: 'Kiem tra thu di', domainOf: ctx.address });
        try {
            await (0, read_back_1.confirmWithReadBack)({
                name: this.name,
                write: () => this.gmail.sendMessage({ flow: ctx.flow, mailbox: ctx.hubAddress }, mail.raw),
                read: async () => {
                    const page = await this.gmail.listMessages(probeRef, { labelIds: ['INBOX'], q: `rfc822msgid:${(0, probe_inbound_step_1.bareMessageId)(mail.messageId)}` });
                    for (const ref of page.messages) {
                        const found = await this.gmail.getMessageMetadata(probeRef, ref.id, ['Message-ID', 'From']);
                        const headers = found.payload?.headers ?? [];
                        const value = (name) => headers.find((item) => item.name.toLowerCase() === name)?.value;
                        const id = value('message-id');
                        if (id === undefined || (0, probe_inbound_step_1.bareMessageId)(id.trim()) !== (0, probe_inbound_step_1.bareMessageId)(mail.messageId))
                            continue;
                        if (addressOf(value('from') ?? '') !== ctx.address.toLowerCase())
                            throw new ProbeFromMismatchError(this.name);
                        return true;
                    }
                    return false;
                },
            }, firstCallAt, { clock: ctx.clock });
            return { step: this.name, status: 'done', firstCallAt };
        }
        catch (error) {
            if (error instanceof ProbeFromMismatchError) {
                // StepFailureKind chưa có loại riêng cho From sai (group.step.ts ngoài Files của TK-14): dùng `conflict` kèm chữ nêu rõ.
                return { step: this.name, status: 'failed', firstCallAt, failure: { kind: 'conflict', message: error.message } };
            }
            return { step: this.name, status: 'failed', firstCallAt, failure: (0, step_executor_1.toStepFailure)(this.name, error) };
        }
    }
};
exports.ProbeOutboundStep = ProbeOutboundStep;
exports.ProbeOutboundStep = ProbeOutboundStep = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(gmail_mail_client_1.GmailMailClient)),
    __param(1, (0, common_1.Inject)(probe_inbound_step_1.PROBE_MAILBOX)),
    __metadata("design:paramtypes", [Object, String])
], ProbeOutboundStep);
