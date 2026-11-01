import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/error-codes';

// SPEC-2/R-17, DSN-1/RZ-38: kiểm đầu vào thông báo của admin (DSN-1/API-56) theo bảng quyết định của R-17. Thuần: không đọc DB, không gọi Google, không log.
// Mỗi trường hợp từ chối một mã riêng (spec chỉ đòi "thông báo riêng", không đặt tên nên task này đặt ở đây, cùng dạng với INVALID_ACCOUNT_INPUT của R-02).
export const ANNOUNCEMENT_SUBJECT_EMPTY = 'ANNOUNCEMENT_SUBJECT_EMPTY';
export const ANNOUNCEMENT_BODY_EMPTY = 'ANNOUNCEMENT_BODY_EMPTY';
export const ANNOUNCEMENT_SUBJECT_LINE_BREAK = 'ANNOUNCEMENT_SUBJECT_LINE_BREAK';
export const ANNOUNCEMENT_NO_RECIPIENTS = 'ANNOUNCEMENT_NO_RECIPIENTS';

export type AnnouncementInputErrorCode = typeof ANNOUNCEMENT_SUBJECT_EMPTY | typeof ANNOUNCEMENT_BODY_EMPTY | typeof ANNOUNCEMENT_SUBJECT_LINE_BREAK;

export interface ValidatedAnnouncement {
  // Nguyên văn như admin nhập (không trim): đúng chuỗi sẽ vào câu hỏi xác nhận và vào tiêu đề thư.
  subject: string;
  body: string;
}

export type AnnouncementValidation = { ok: true; value: ValidatedAnnouncement } | { ok: false; code: AnnouncementInputErrorCode };

// Lỗi 400 của một hàng trong bảng R-17; thân phản hồi chỉ có mã, không bao giờ có tiêu đề hay nội dung.
export const announcementRejected = (code: string): AppError => new AppError(code, 400);

// Ký tự trắng theo String.prototype.trim (dấu cách, tab, CR, LF, NBSP và khoảng trắng Unicode): chuỗi chỉ có chúng là rỗng. Không phải chuỗi thì coi như rỗng.
const isBlank = (value: unknown): boolean => typeof value !== 'string' || value.trim() === '';

@Injectable()
export class AnnouncementValidator {
  // Hàng đầu tiên trong bảng R-17 mà đầu vào vi phạm thì thắng (mỗi lần từ chối đúng một lý do):
  // tiêu đề rỗng, nội dung rỗng, CR hoặc LF trong tiêu đề. Hàng "không có người nhận" cần DB nên do controller kiểm sau cùng.
  validate(input: { subject?: unknown; body?: unknown }): AnnouncementValidation {
    if (isBlank(input.subject)) return { ok: false, code: ANNOUNCEMENT_SUBJECT_EMPTY };
    if (isBlank(input.body)) return { ok: false, code: ANNOUNCEMENT_BODY_EMPTY };
    const subject = input.subject as string;
    // Kiểm trên chuỗi nguyên văn, kể cả xuống dòng ở hai đầu: chặn chèn header (R-17). Tab được phép.
    if (/[\r\n]/.test(subject)) return { ok: false, code: ANNOUNCEMENT_SUBJECT_LINE_BREAK };
    return { ok: true, value: { subject, body: input.body as string } };
  }
}
