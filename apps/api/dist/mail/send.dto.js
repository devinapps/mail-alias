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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SendMailDto = exports.ReplyDto = void 0;
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const compose_prefill_1 = require("./compose-prefill");
const mail_ownership_lookup_1 = require("./mail-ownership.lookup");
// DSN-1/RZ-57: thư được trả lời; id Gmail dạng hợp lệ (id sai dạng không chạm DB).
class ReplyDto {
    messageId;
    // DSN-1/API-76: thiếu thì xử lý như Reply (client cũ chỉ gửi messageId).
    mode;
}
exports.ReplyDto = ReplyDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.Matches)(mail_ownership_lookup_1.ID_FORMAT),
    __metadata("design:type", String)
], ReplyDto.prototype, "messageId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(compose_prefill_1.COMPOSE_MODES),
    __metadata("design:type", String)
], ReplyDto.prototype, "mode", void 0);
// DSN-1/API-76. SPEC-3/R-10, DSN-1/RZ-54: To bắt buộc và mọi địa chỉ phải đúng cú pháp (400); subject và bodyText có thể rỗng;
// không đặt giới hạn số người nhận (không ArrayMaxSize).
class SendMailDto {
    idempotencyKey;
    to;
    cc;
    bcc;
    subject;
    bodyText;
    // DSN-1/API-76, RZ-63: mã các tệp tạm đã tải lên (API-70..74) của bản soạn này.
    uploadIds;
    reply;
    // DSN-1/API-76, SPEC-3/R-15: partId các đính kèm gốc giữ lại khi chuyển tiếp (chỉ nhận với reply.mode = forward).
    forwardAttachmentIds;
}
exports.SendMailDto = SendMailDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    __metadata("design:type", String)
], SendMailDto.prototype, "idempotencyKey", void 0);
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayNotEmpty)(),
    (0, class_validator_1.IsEmail)({}, { each: true }),
    __metadata("design:type", Array)
], SendMailDto.prototype, "to", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsEmail)({}, { each: true }),
    __metadata("design:type", Array)
], SendMailDto.prototype, "cc", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsEmail)({}, { each: true }),
    __metadata("design:type", Array)
], SendMailDto.prototype, "bcc", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], SendMailDto.prototype, "subject", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    __metadata("design:type", String)
], SendMailDto.prototype, "bodyText", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsUUID)(undefined, { each: true }),
    __metadata("design:type", Array)
], SendMailDto.prototype, "uploadIds", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => ReplyDto),
    __metadata("design:type", ReplyDto)
], SendMailDto.prototype, "reply", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.IsString)({ each: true }),
    __metadata("design:type", Array)
], SendMailDto.prototype, "forwardAttachmentIds", void 0);
