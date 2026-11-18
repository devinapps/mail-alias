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
exports.GmailPushController = void 0;
const common_1 = require("@nestjs/common");
const public_decorator_1 = require("../auth/public.decorator");
const pubsub_oidc_guard_1 = require("../auth/pubsub-oidc.guard");
const error_codes_1 = require("../common/errors/error-codes");
const sync_service_1 = require("./sync.service");
const badRequest = () => new error_codes_1.AppError(error_codes_1.ErrorCode.BAD_REQUEST, 400);
// Thông điệp Pub/Sub push: { message: { data: base64(JSON { emailAddress, historyId }) } }. Hỏng ở bất kỳ bước nào thì 400.
function parsePush(body) {
    const data = body?.message?.data;
    if (typeof data !== 'string' || data === '')
        throw badRequest();
    let payload;
    try {
        payload = JSON.parse(Buffer.from(data, 'base64').toString('utf8'));
    }
    catch {
        throw badRequest();
    }
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload))
        throw badRequest();
    const { emailAddress, historyId } = payload;
    if (typeof emailAddress !== 'string' || emailAddress === '')
        throw badRequest();
    // Gmail gửi historyId là số; chấp nhận chuỗi chữ số. Số vượt miền số nguyên an toàn đã mất độ chính xác khi parse JSON nên bị từ chối.
    const text = typeof historyId === 'number' && Number.isSafeInteger(historyId) && historyId >= 0 ? String(historyId) : historyId;
    if (typeof text !== 'string' || !/^\d{1,19}$/.test(text))
        throw badRequest();
    return { emailAddress, historyId: text };
}
// DSN-1/API-81, SPEC-1/R-06: route công khai (không phiên) tự xác thực bằng token OIDC của Pub/Sub. Trả 204 ngay; history xử lý nền.
let GmailPushController = class GmailPushController {
    sync;
    constructor(sync) {
        this.sync = sync;
    }
    push(body) {
        const { emailAddress, historyId } = parsePush(body);
        this.sync.handlePush(emailAddress, historyId);
    }
};
exports.GmailPushController = GmailPushController;
__decorate([
    (0, public_decorator_1.Public)(),
    (0, common_1.UseGuards)(pubsub_oidc_guard_1.PubsubOidcGuard),
    (0, common_1.Post)('push'),
    (0, common_1.HttpCode)(204),
    __param(0, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", void 0)
], GmailPushController.prototype, "push", null);
exports.GmailPushController = GmailPushController = __decorate([
    (0, common_1.Controller)('internal/gmail'),
    __param(0, (0, common_1.Inject)(sync_service_1.SyncService)),
    __metadata("design:paramtypes", [sync_service_1.SyncService])
], GmailPushController);
