"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnnouncementValidator = exports.announcementRejected = exports.ANNOUNCEMENT_NO_RECIPIENTS = exports.ANNOUNCEMENT_SUBJECT_LINE_BREAK = exports.ANNOUNCEMENT_BODY_EMPTY = exports.ANNOUNCEMENT_SUBJECT_EMPTY = void 0;
const common_1 = require("@nestjs/common");
const error_codes_1 = require("../../common/errors/error-codes");
// SPEC-2/R-17, DSN-1/RZ-38: kiểm đầu vào thông báo của admin (DSN-1/API-56) theo bảng quyết định của R-17. Thuần: không đọc DB, không gọi Google, không log.
// Mỗi trường hợp từ chối một mã riêng (spec chỉ đòi "thông báo riêng", không đặt tên nên task này đặt ở đây, cùng dạng với INVALID_ACCOUNT_INPUT của R-02).
exports.ANNOUNCEMENT_SUBJECT_EMPTY = 'ANNOUNCEMENT_SUBJECT_EMPTY';
exports.ANNOUNCEMENT_BODY_EMPTY = 'ANNOUNCEMENT_BODY_EMPTY';
exports.ANNOUNCEMENT_SUBJECT_LINE_BREAK = 'ANNOUNCEMENT_SUBJECT_LINE_BREAK';
exports.ANNOUNCEMENT_NO_RECIPIENTS = 'ANNOUNCEMENT_NO_RECIPIENTS';
// Lỗi 400 của một hàng trong bảng R-17; thân phản hồi chỉ có mã, không bao giờ có tiêu đề hay nội dung.
const announcementRejected = (code) => new error_codes_1.AppError(code, 400);
exports.announcementRejected = announcementRejected;
// Ký tự trắng theo String.prototype.trim (dấu cách, tab, CR, LF, NBSP và khoảng trắng Unicode): chuỗi chỉ có chúng là rỗng. Không phải chuỗi thì coi như rỗng.
const isBlank = (value) => typeof value !== 'string' || value.trim() === '';
let AnnouncementValidator = class AnnouncementValidator {
    // Hàng đầu tiên trong bảng R-17 mà đầu vào vi phạm thì thắng (mỗi lần từ chối đúng một lý do):
    // tiêu đề rỗng, nội dung rỗng, CR hoặc LF trong tiêu đề. Hàng "không có người nhận" cần DB nên do controller kiểm sau cùng.
    validate(input) {
        if (isBlank(input.subject))
            return { ok: false, code: exports.ANNOUNCEMENT_SUBJECT_EMPTY };
        if (isBlank(input.body))
            return { ok: false, code: exports.ANNOUNCEMENT_BODY_EMPTY };
        const subject = input.subject;
        // Kiểm trên chuỗi nguyên văn, kể cả xuống dòng ở hai đầu: chặn chèn header (R-17). Tab được phép.
        if (/[\r\n]/.test(subject))
            return { ok: false, code: exports.ANNOUNCEMENT_SUBJECT_LINE_BREAK };
        return { ok: true, value: { subject, body: input.body } };
    }
};
exports.AnnouncementValidator = AnnouncementValidator;
exports.AnnouncementValidator = AnnouncementValidator = __decorate([
    (0, common_1.Injectable)()
], AnnouncementValidator);
