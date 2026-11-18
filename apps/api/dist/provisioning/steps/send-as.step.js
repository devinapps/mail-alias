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
exports.SendAsStep = void 0;
const common_1 = require("@nestjs/common");
const gmail_client_1 = require("../../google/gmail.client");
const read_back_1 = require("../../google/read-back");
const send_as_1 = require("../../google/send-as");
const step_executor_1 = require("../step-executor");
// DSN-1/RZ-25, DSN-1/RZ-27 bước `send_as`: đăng ký địa chỉ alias làm send-as trên hộp thư của hub (thử lại theo TK-07), done khi đọc lại thấy.
// createSendAsWithRetry không xử lý 409 khi chạy lại bước đã tạo sẵn, nên 409 đi theo `conflict`: nhận khi send-as đó đã có thật trên hub.
let SendAsStep = class SendAsStep {
    gmail;
    name = 'send_as';
    constructor(gmail) {
        this.gmail = gmail;
    }
    async run(ctx) {
        const firstCallAt = ctx.firstCallAt ?? ctx.clock.now();
        const ref = { flow: ctx.flow, mailbox: ctx.hubAddress };
        try {
            await (0, read_back_1.confirmWithReadBack)({
                name: this.name,
                write: () => (0, send_as_1.createSendAsWithRetry)(this.gmail, ref, { sendAsEmail: ctx.address }, { clock: ctx.clock }),
                read: async () => {
                    await this.gmail.getSendAs(ref, ctx.address);
                    return true;
                },
                conflict: {
                    intendedHolder: ctx.hubAddress,
                    lookupHolder: async () => {
                        try {
                            await this.gmail.getSendAs(ref, ctx.address);
                            return ctx.hubAddress;
                        }
                        catch (error) {
                            // 404: không có send-as nào giữ địa chỉ (409 do thứ khác), không tra ra bên giữ.
                            if (error instanceof Error && 'status' in error && error.status === 404)
                                return undefined;
                            throw error;
                        }
                    },
                },
            }, firstCallAt, { clock: ctx.clock });
            return { step: this.name, status: 'done', firstCallAt };
        }
        catch (error) {
            return { step: this.name, status: 'failed', firstCallAt, failure: (0, step_executor_1.toStepFailure)(this.name, error) };
        }
    }
};
exports.SendAsStep = SendAsStep;
exports.SendAsStep = SendAsStep = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(gmail_client_1.GmailSendAsClient)),
    __metadata("design:paramtypes", [Object])
], SendAsStep);
