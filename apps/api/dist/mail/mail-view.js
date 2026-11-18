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
exports.ThreadListQueryDto = exports.MAIL_VIEWS = void 0;
const class_validator_1 = require("class-validator");
// SPEC-3/R-03, DSN-1/RZ-47: năm view cố định của API; mọi giá trị khác (kể cả tên label Gmail như INBOX, SPAM, STARRED) bị DTO từ chối bằng 400.
exports.MAIL_VIEWS = ['inbox', 'sent', 'spam', 'trash', 'imported'];
// Query của API-60. Chỉ có view và cursor: địa chỉ hay id alias, label và thư mục không phải trường nên bị ValidationPipe (forbidNonWhitelisted) từ chối 400
// (SPEC-3/R-03). Cursor mờ với trình duyệt; TK-10 giải mã nó.
class ThreadListQueryDto {
    view;
    cursor;
}
exports.ThreadListQueryDto = ThreadListQueryDto;
__decorate([
    (0, class_validator_1.IsIn)(exports.MAIL_VIEWS),
    __metadata("design:type", String)
], ThreadListQueryDto.prototype, "view", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(2048),
    __metadata("design:type", String)
], ThreadListQueryDto.prototype, "cursor", void 0);
