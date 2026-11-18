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
exports.GmailSendAsClient = void 0;
const common_1 = require("@nestjs/common");
const gmail_mail_client_1 = require("./gmail-mail.client");
const google_auth_service_1 = require("./google-auth.service");
const google_errors_1 = require("./google-errors");
const scopes_1 = require("./scopes");
let GmailSendAsClient = class GmailSendAsClient {
    baseUrl;
    transport;
    constructor(auth, options = {}) {
        this.baseUrl = options.baseUrl ?? gmail_mail_client_1.DEFAULT_GMAIL_BASE_URL;
        const timeoutMs = options.timeoutMs ?? gmail_mail_client_1.DEFAULT_GMAIL_TIMEOUT_MS;
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
            throw new Error('GmailSendAsClient: timeoutMs must be a positive number');
        this.transport = { auth, doFetch: options.fetch ?? fetch, timeoutMs };
    }
    async getSendAs(ref, sendAsEmail) {
        return this.json(ref, scopes_1.GOOGLE_SCOPES.gmail_modify, `settings/sendAs/${sendAsKey(sendAsEmail)}`);
    }
    // Sau khi tạo, Gmail có thể trả "sendAsEmail is not a valid user or group" khi group chưa lan truyền: lỗi tạm mà người gọi thử lại theo
    // DSN-1/RZ-27 (client không tự thử lại, câu của Google nằm ở `detail` của lỗi).
    async createSendAs(ref, input) {
        sendAsKey(input.sendAsEmail);
        const { sendAsEmail, displayName, replyToAddress, treatAsAlias } = input;
        const body = {
            sendAsEmail,
            ...(displayName === undefined ? {} : { displayName }),
            ...(replyToAddress === undefined ? {} : { replyToAddress }),
            ...(treatAsAlias === undefined ? {} : { treatAsAlias }),
        };
        return this.json(ref, scopes_1.GOOGLE_SCOPES.gmail_settings_sharing, 'settings/sendAs', { method: 'POST', body });
    }
    async deleteSendAs(ref, sendAsEmail) {
        await (0, google_errors_1.callGoogleJson)(this.transport, this.request(ref, scopes_1.GOOGLE_SCOPES.gmail_settings_sharing, `settings/sendAs/${sendAsKey(sendAsEmail)}`, { method: 'DELETE' }), {
            allowEmpty: true,
        });
    }
    request(ref, scope, path, init = {}) {
        return { access: { flow: ref.flow, mailbox: ref.mailbox, scope }, url: `${this.baseUrl}/gmail/v1/users/me/${path}`, ...init };
    }
    json(ref, scope, path, init = {}) {
        return (0, google_errors_1.callGoogleJson)(this.transport, this.request(ref, scope, path, init), {});
    }
};
exports.GmailSendAsClient = GmailSendAsClient;
exports.GmailSendAsClient = GmailSendAsClient = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Inject)(google_auth_service_1.GoogleAuthService)),
    __param(1, (0, common_1.Optional)()),
    __param(1, (0, common_1.Inject)(gmail_mail_client_1.GMAIL_MAIL_CLIENT_OPTIONS)),
    __metadata("design:paramtypes", [Object, Object])
], GmailSendAsClient);
function sendAsKey(value) {
    if (typeof value !== 'string' || value.trim() === '')
        throw new RangeError('sendAsEmail must not be blank');
    return encodeURIComponent(value);
}
